import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import yauzl from 'yauzl';
import { XMLParser } from 'fast-xml-parser';
import type {
  MediaType,
  ParsedPack,
  ParsedQuestion,
  ParsedRound,
  ParsedTheme,
  QuestionAtom,
  QuestionKind,
} from '../../shared/types.js';

export interface SiqParseLimits {
  maxZipEntries: number;
  maxSingleFileBytes: number;
  maxTotalUncompressedBytes: number;
}

const ALLOWED_MEDIA_EXTS: Record<string, MediaType> = {
  '.jpg': 'image',
  '.jpeg': 'image',
  '.png': 'image',
  '.gif': 'image',
  '.webp': 'image',
  '.mp3': 'audio',
  '.ogg': 'audio',
  '.wav': 'audio',
  '.m4a': 'audio',
  '.mp4': 'video',
  '.webm': 'video',
  '.mov': 'video',
};

const MEDIA_FOLDERS = new Set(['images', 'audio', 'video']);

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function safeDecode(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/**
 * Validates zip entry path against Zip-Slip (path traversal, null bytes, drive letters).
 * Returns normalized posix path without leading slashes, or null if unsafe.
 */
function sanitizeZipPath(rawName: string): string | null {
  if (!rawName || rawName.includes('\0')) return null;
  const unified = rawName.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified)) return null;
  const normalized = path.posix.normalize(unified);
  if (
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.includes('/../')
  ) {
    return null;
  }
  return normalized;
}

function openZip(filePath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: true }, (err, zipFile) => {
      if (err || !zipFile) return reject(err ?? new Error('Не удалось открыть архив .siq'));
      resolve(zipFile);
    });
  });
}

function readEntryStream(
  zipFile: yauzl.ZipFile,
  entry: yauzl.Entry
): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (err, stream) => {
      if (err || !stream) return reject(err ?? new Error(`Ошибка чтения файла ${entry.fileName}`));
      resolve(stream);
    });
  });
}

async function readStreamToBuffer(
  stream: NodeJS.ReadableStream,
  maxBytes: number
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Превышен допустимый размер файла внутри архива');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function writeStreamWithLimit(
  stream: NodeJS.ReadableStream,
  destPath: string,
  maxBytes: number
): Promise<number> {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    let total = 0;
    let failed = false;

    const fail = (err: Error) => {
      if (failed) return;
      failed = true;
      out.destroy();
      reject(err);
    };

    stream.on('data', (chunk: Buffer | string) => {
      const len = Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
      total += len;
      if (total > maxBytes) {
        (stream as fs.ReadStream).destroy?.();
        fail(new Error('Превышен лимит размера медиафайла внутри архива'));
      }
    });
    stream.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (!failed) resolve(total);
    });
    stream.pipe(out);
  });
}

function getTextNode(node: unknown): string {
  if (typeof node === 'string') return node.trim();
  if (typeof node === 'number') return String(node);
  if (node && typeof node === 'object') {
    const text = (node as Record<string, unknown>)['#text'];
    if (typeof text === 'string') return text.trim();
    if (typeof text === 'number') return String(text);
  }
  return '';
}

function mapMediaRef(
  rawRef: string,
  mediaMap: Map<string, { url: string; type: MediaType }>,
  preferredType?: MediaType
): QuestionAtom | null {
  const cleaned = rawRef.startsWith('@') ? rawRef.slice(1) : rawRef;
  const decoded = safeDecode(cleaned).trim();
  const key = decoded.toLowerCase();

  let found = mediaMap.get(key);
  if (!found) {
    // Fallback by basename
    const base = path.posix.basename(decoded).toLowerCase();
    found = mediaMap.get(base);
  }
  if (!found) return null;
  return {
    type: preferredType && preferredType !== 'text' ? preferredType : found.type,
    content: found.url,
  };
}

function parseAtomType(rawType: string | undefined): MediaType {
  switch ((rawType || '').toLowerCase()) {
    case 'image':
      return 'image';
    case 'voice':
    case 'audio':
      return 'audio';
    case 'video':
      return 'video';
    default:
      return 'text';
  }
}

function parseQuestionKind(qNode: Record<string, unknown>): {
  kind: QuestionKind;
  catTheme?: string;
  catPrice?: number;
} {
  const typeNode = qNode.type as Record<string, unknown> | undefined;
  if (!typeNode || typeof typeNode !== 'object') {
    return { kind: 'simple' };
  }
  const typeName = String(typeNode['@_name'] || '').toLowerCase();
  const params = toArray(typeNode.param as Record<string, unknown> | Record<string, unknown>[]);
  const paramMap = new Map<string, string>();
  for (const p of params) {
    const name = String(p?.['@_name'] || '').toLowerCase();
    paramMap.set(name, getTextNode(p));
  }

  if (typeName === 'cat' || typeName === 'bagcat' || typeName === 'secret' || typeName === 'secretnoquestion') {
    const costRaw = Number(paramMap.get('cost'));
    return {
      kind: 'cat',
      catTheme: paramMap.get('theme') || undefined,
      catPrice: Number.isFinite(costRaw) && costRaw > 0 ? costRaw : undefined,
    };
  }
  if (typeName === 'auction' || typeName === 'stake') {
    return { kind: 'auction' };
  }
  if (typeName === 'sponsored' || typeName === 'nobutton') {
    return { kind: 'sponsored' };
  }
  return { kind: 'simple' };
}

function parseAtomsFromScenario(
  scenarioNode: unknown,
  mediaMap: Map<string, { url: string; type: MediaType }>
): { question: QuestionAtom[]; answer: QuestionAtom[] } {
  const question: QuestionAtom[] = [];
  const answer: QuestionAtom[] = [];
  if (!scenarioNode || typeof scenarioNode !== 'object') {
    return { question, answer };
  }

  const atoms = toArray((scenarioNode as Record<string, unknown>).atom);
  let target = question;

  for (const atom of atoms) {
    if (atom === null || atom === undefined) continue;
    const obj = typeof atom === 'object' ? (atom as Record<string, unknown>) : null;
    const rawType = obj ? String(obj['@_type'] || '').toLowerCase() : '';
    const text = getTextNode(atom);
    const timeAttr = obj ? Number(obj['@_time']) : NaN;
    const durationMs = Number.isFinite(timeAttr) && timeAttr > 0 ? timeAttr * 1000 : undefined;

    if (rawType === 'marker') {
      target = answer;
      continue;
    }

    if (rawType === 'say') {
      if (text) target.push({ type: 'text', content: text, durationMs });
      continue;
    }

    if (text.startsWith('@')) {
      const mapped = mapMediaRef(text, mediaMap, parseAtomType(rawType));
      if (mapped) {
        if (durationMs) mapped.durationMs = durationMs;
        target.push(mapped);
      } else {
        target.push({ type: 'text', content: `[Медиафайл не найден: ${text.slice(1)}]`, durationMs });
      }
      continue;
    }

    const declaredType = parseAtomType(rawType);
    if (declaredType !== 'text' && text) {
      const mapped = mapMediaRef(text, mediaMap, declaredType);
      if (mapped) {
        if (durationMs) mapped.durationMs = durationMs;
        target.push(mapped);
        continue;
      }
    }

    if (text) {
      target.push({ type: 'text', content: text, durationMs });
    }
  }

  return { question, answer };
}

/**
 * Supports SIGame v5 <params><param name="question"> / <param name="answer"> format.
 */
function parseAtomsFromParams(
  paramsNode: unknown,
  mediaMap: Map<string, { url: string; type: MediaType }>
): { question: QuestionAtom[]; answer: QuestionAtom[] } {
  const question: QuestionAtom[] = [];
  const answer: QuestionAtom[] = [];
  if (!paramsNode || typeof paramsNode !== 'object') {
    return { question, answer };
  }

  const params = toArray((paramsNode as Record<string, unknown>).param);
  for (const param of params) {
    if (!param || typeof param !== 'object') continue;
    const pObj = param as Record<string, unknown>;
    const name = String(pObj['@_name'] || '').toLowerCase();
    const target = name === 'answer' ? answer : name === 'question' ? question : null;
    if (!target) continue;

    const items = toArray(pObj.item);
    for (const item of items) {
      if (item === null || item === undefined) continue;
      const iObj = typeof item === 'object' ? (item as Record<string, unknown>) : null;
      const rawType = iObj ? String(iObj['@_type'] || '').toLowerCase() : 'text';
      const isRef = iObj ? String(iObj['@_isRef'] || '').toLowerCase() === 'true' : false;
      const text = getTextNode(item);
      const durAttr = iObj ? Number(iObj['@_duration']) : NaN;
      const durationMs =
        Number.isFinite(durAttr) && durAttr > 0
          ? durAttr > 100
            ? durAttr
            : durAttr * 1000
          : undefined;

      if (!text) continue;
      if (isRef || text.startsWith('@') || ['image', 'audio', 'voice', 'video'].includes(rawType)) {
        const mapped = mapMediaRef(text, mediaMap, parseAtomType(rawType));
        if (mapped) {
          if (durationMs) mapped.durationMs = durationMs;
          target.push(mapped);
          continue;
        }
      }
      target.push({ type: 'text', content: text, durationMs });
    }
  }

  return { question, answer };
}

function parseContentXml(
  xmlText: string,
  mediaMap: Map<string, { url: string; type: MediaType }>
): ParsedPack {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false, // Prevents XXE & entity expansion bombs
    trimValues: true,
    allowBooleanAttributes: false,
  });

  const parsed = parser.parse(xmlText) as Record<string, unknown>;
  const pkg = parsed.package as Record<string, unknown> | undefined;
  if (!pkg || typeof pkg !== 'object') {
    throw new Error('В content.xml отсутствует корневой тег <package>');
  }

  const title = String(pkg['@_name'] || 'Без названия').trim().slice(0, 120) || 'Без названия';
  const info = pkg.info as Record<string, unknown> | undefined;
  const authors = info?.authors as Record<string, unknown> | undefined;
  const authorList = toArray(authors?.author).map(getTextNode).filter(Boolean);
  const author = authorList.join(', ').slice(0, 120) || 'Неизвестен';
  const date = pkg['@_date'] ? String(pkg['@_date']).slice(0, 40) : undefined;

  const roundsNode = pkg.rounds as Record<string, unknown> | undefined;
  const rawRounds = toArray(roundsNode?.round);
  if (rawRounds.length === 0) {
    throw new Error('В пакете нет ни одного раунда');
  }

  const rounds: ParsedRound[] = [];

  rawRounds.forEach((rNode, rIdx) => {
    if (!rNode || typeof rNode !== 'object') return;
    const rObj = rNode as Record<string, unknown>;
    const rName = String(rObj['@_name'] || `Раунд ${rIdx + 1}`).trim().slice(0, 80);
    const rType = String(rObj['@_type'] || '').toLowerCase();
    const isFinal = rType === 'final' || rName.toLowerCase().includes('финал');

    const themesNode = rObj.themes as Record<string, unknown> | undefined;
    const rawThemes = toArray(themesNode?.theme);
    const themes: ParsedTheme[] = [];

    for (const tNode of rawThemes) {
      if (!tNode || typeof tNode !== 'object') continue;
      const tObj = tNode as Record<string, unknown>;
      const tName = String(tObj['@_name'] || 'Без темы').trim().slice(0, 100);
      const tInfo = tObj.info as Record<string, unknown> | undefined;
      const tComment = getTextNode(tInfo?.comments) || undefined;

      const questionsNode = tObj.questions as Record<string, unknown> | undefined;
      const rawQuestions = toArray(questionsNode?.question);
      const questions: ParsedQuestion[] = [];

      rawQuestions.forEach((qNode, qIdx) => {
        if (!qNode || typeof qNode !== 'object') return;
        const qObj = qNode as Record<string, unknown>;
        const priceRaw = Number(qObj['@_price']);
        const price = Number.isFinite(priceRaw) && priceRaw >= 0 ? priceRaw : (qIdx + 1) * 100;

        const { kind, catTheme, catPrice } = parseQuestionKind(qObj);

        const fromScenario = parseAtomsFromScenario(qObj.scenario, mediaMap);
        const fromParams = parseAtomsFromParams(qObj.params, mediaMap);
        const scenario = fromScenario.question.length > 0 ? fromScenario.question : fromParams.question;
        const answerAtoms = fromScenario.answer.length > 0 ? fromScenario.answer : fromParams.answer;

        const rightNode = qObj.right as Record<string, unknown> | undefined;
        const rightAnswers = toArray(rightNode?.answer).map(getTextNode).filter(Boolean);
        const wrongNode = qObj.wrong as Record<string, unknown> | undefined;
        const wrongAnswers = toArray(wrongNode?.answer).map(getTextNode).filter(Boolean);

        if (scenario.length === 0) {
          scenario.push({ type: 'text', content: '(Пустой вопрос)' });
        }

        const qInfo = qObj.info as Record<string, unknown> | undefined;
        const qComment = getTextNode(qInfo?.comments) || undefined;

        questions.push({
          id: `${rIdx}-${themes.length}-${qIdx}`,
          price,
          kind,
          catTheme,
          catPrice,
          scenario,
          answer: answerAtoms,
          rightAnswers,
          wrongAnswers,
          comment: qComment,
        });
      });

      if (questions.length > 0) {
        themes.push({ name: tName, comment: tComment, questions });
      }
    }

    if (themes.length > 0) {
      rounds.push({ name: rName, isFinal, themes });
    }
  });

  if (rounds.length === 0) {
    throw new Error('В пакете не найдено ни одной темы с вопросами');
  }

  return { title, author, date, rounds };
}

export async function parseAndExtractSiq(
  zipFilePath: string,
  packId: string,
  mediaRootDir: string,
  limits: SiqParseLimits
): Promise<ParsedPack> {
  const packMediaDir = path.join(mediaRootDir, packId);
  const mediaMap = new Map<string, { url: string; type: MediaType }>();
  const holder: { contentXmlBuffer: Buffer | null } = { contentXmlBuffer: null };
  let totalUncompressed = 0;
  let entryCount = 0;
  let dirCreated = false;

  try {
    const zipFile = await openZip(zipFilePath);

    await new Promise<void>((resolve, reject) => {
      let stopped = false;

      const fail = (err: Error) => {
        if (stopped) return;
        stopped = true;
        zipFile.close();
        reject(err);
      };

      zipFile.on('error', (err) => fail(err));
      zipFile.on('end', () => {
        if (!stopped) resolve();
      });

      zipFile.on('entry', (entry: yauzl.Entry) => {
        if (stopped) return;

        entryCount += 1;
        if (entryCount > limits.maxZipEntries) {
          fail(new Error(`Слишком много файлов в архиве (максимум ${limits.maxZipEntries})`));
          return;
        }

        const safePath = sanitizeZipPath(entry.fileName);
        if (!safePath) {
          fail(new Error('Обнаружен небезопасный путь файла в архиве'));
          return;
        }

        // Skip directory entries
        if (entry.fileName.endsWith('/') || entry.fileName.endsWith('\\')) {
          zipFile.readEntry();
          return;
        }

        if (entry.uncompressedSize > limits.maxSingleFileBytes) {
          fail(new Error('Один из файлов внутри архива слишком большой'));
          return;
        }

        const lower = safePath.toLowerCase();

        // Main content.xml
        if (lower === 'content.xml') {
          readEntryStream(zipFile, entry)
            .then((stream) => readStreamToBuffer(stream, Math.min(limits.maxSingleFileBytes, 15 * 1024 * 1024)))
            .then((buf) => {
              totalUncompressed += buf.length;
              if (totalUncompressed > limits.maxTotalUncompressedBytes) {
                throw new Error('Превышен общий лимит размера распакованного пакета');
              }
              holder.contentXmlBuffer = buf;
              zipFile.readEntry();
            })
            .catch(fail);
          return;
        }

        // Extract only allowlisted media inside Images/ Audio/ Video/
        const parts = safePath.split('/');
        const folder = parts.length >= 2 ? parts[0].toLowerCase() : '';
        const ext = path.posix.extname(lower);
        const mediaType = ALLOWED_MEDIA_EXTS[ext];

        if (MEDIA_FOLDERS.has(folder) && mediaType) {
          if (!dirCreated) {
            fs.mkdirSync(packMediaDir, { recursive: true });
            dirCreated = true;
          }
          const safeFilename = `${crypto.randomUUID()}${ext}`;
          const destPath = path.join(packMediaDir, safeFilename);
          const url = `/media/${packId}/${safeFilename}`;

          readEntryStream(zipFile, entry)
            .then((stream) => writeStreamWithLimit(stream, destPath, limits.maxSingleFileBytes))
            .then((written) => {
              totalUncompressed += written;
              if (totalUncompressed > limits.maxTotalUncompressedBytes) {
                throw new Error('Превышен общий лимит размера распакованного пакета');
              }
              const baseDecoded = safeDecode(path.posix.basename(safePath)).toLowerCase();
              const fullDecoded = safeDecode(safePath).toLowerCase();
              mediaMap.set(baseDecoded, { url, type: mediaType });
              mediaMap.set(fullDecoded, { url, type: mediaType });
              zipFile.readEntry();
            })
            .catch(fail);
          return;
        }

        // Ignore unknown/disallowed files (e.g., .html, .svg, .exe, metadata) safely
        zipFile.readEntry();
      });

      zipFile.readEntry();
    });

    if (!holder.contentXmlBuffer) {
      throw new Error('В архиве не найден файл content.xml — это не корректный .siq пакет');
    }

    const xmlText = holder.contentXmlBuffer.toString('utf8').replace(/^\uFEFF/, '');
    return parseContentXml(xmlText, mediaMap);
  } catch (err) {
    if (dirCreated) {
      fs.rmSync(packMediaDir, { recursive: true, force: true });
    }
    throw err;
  }
}
