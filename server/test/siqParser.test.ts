import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { parseAndExtractSiq } from '../src/siqParser.js';

const DEFAULT_LIMITS = {
  maxZipEntries: 50,
  maxSingleFileBytes: 5 * 1024 * 1024,
  maxTotalUncompressedBytes: 10 * 1024 * 1024,
};

async function createTempSiq(build: (zip: JSZip) => void): Promise<string> {
  const zip = new JSZip();
  build(zip);
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const filePath = path.join(os.tmpdir(), `test-${Date.now()}-${Math.random()}.siq`);
  fs.writeFileSync(filePath, buf);
  return filePath;
}

test('parses valid .siq with text, image, audio, special question and final round', async () => {
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'svoya-media-'));
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <package name="Тестовый пак" date="01.01.2026">
    <info><authors><author>Автор Тест</author></authors></info>
    <rounds>
      <round name="Раунд 1">
        <themes>
          <theme name="Космос">
            <questions>
              <question price="100">
                <scenario>
                  <atom>Какая планета четвёртая от Солнца?</atom>
                </scenario>
                <right><answer>Марс</answer></right>
              </question>
              <question price="200">
                <type name="cat">
                  <param name="theme">Животные</param>
                  <param name="cost">300</param>
                </type>
                <scenario>
                  <atom type="image">@cat.png</atom>
                  <atom type="marker"></atom>
                  <atom>Это кот!</atom>
                </scenario>
                <right><answer>Кот</answer></right>
              </question>
            </questions>
          </theme>
        </themes>
      </round>
      <round name="Финал" type="final">
        <themes>
          <theme name="История">
            <questions>
              <question price="0">
                <scenario><atom>Финальный вопрос</atom></scenario>
                <right><answer>Финальный ответ</answer></right>
              </question>
            </questions>
          </theme>
        </themes>
      </round>
    </rounds>
  </package>`;

  const siqPath = await createTempSiq((zip) => {
    zip.file('content.xml', xml);
    zip.file('Images/cat.png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    // Unsafe/disallowed files should be ignored silently
    zip.file('Images/evil.svg', '<svg onload="alert(1)"/>');
    zip.file('Html/script.html', '<script>alert(1)</script>');
  });

  try {
    const packId = '11111111-1111-4111-8111-111111111111';
    const parsed = await parseAndExtractSiq(siqPath, packId, mediaRoot, DEFAULT_LIMITS);
    assert.equal(parsed.title, 'Тестовый пак');
    assert.equal(parsed.author, 'Автор Тест');
    assert.equal(parsed.rounds.length, 2);
    assert.equal(parsed.rounds[1].isFinal, true);

    const catQ = parsed.rounds[0].themes[0].questions[1];
    assert.equal(catQ.kind, 'cat');
    assert.equal(catQ.catTheme, 'Животные');
    assert.equal(catQ.catPrice, 300);
    assert.equal(catQ.scenario[0].type, 'image');
    assert.match(catQ.scenario[0].content, new RegExp(`^/media/${packId}/[0-9a-f-]+\\.png$`));
    assert.equal(catQ.answer[0].content, 'Это кот!');

    // Verify no .svg or .html extracted
    const extracted = fs.readdirSync(path.join(mediaRoot, packId));
    assert.equal(extracted.length, 1);
    assert.ok(extracted[0].endsWith('.png'));
  } finally {
    fs.rmSync(siqPath, { force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  }
});

test('rejects zip-slip traversal paths', async () => {
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'svoya-media-'));
  const siqPath = await createTempSiq((zip) => {
    zip.file('content.xml', '<package name="Evil"><rounds/></package>');
    zip.file('../outside.png', Buffer.from([1, 2, 3]));
  });

  try {
    await assert.rejects(
      () => parseAndExtractSiq(siqPath, '22222222-2222-4222-8222-222222222222', mediaRoot, DEFAULT_LIMITS),
      /небезопасный путь|invalid relative path/i
    );
  } finally {
    fs.rmSync(siqPath, { force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  }
});

test('rejects archive without content.xml', async () => {
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'svoya-media-'));
  const siqPath = await createTempSiq((zip) => {
    zip.file('Images/a.png', Buffer.from([1, 2, 3]));
  });

  try {
    await assert.rejects(
      () => parseAndExtractSiq(siqPath, '33333333-3333-4333-8333-333333333333', mediaRoot, DEFAULT_LIMITS),
      /content\.xml/i
    );
  } finally {
    fs.rmSync(siqPath, { force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  }
});
