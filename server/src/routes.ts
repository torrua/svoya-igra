import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import type { AppDatabase } from './db.js';
import type { GameEngine } from './gameEngine.js';
import { createSessionToken, isAuthorized, verifyPassword } from './auth.js';
import { parseAndExtractSiq } from './siqParser.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const loginSchema = z.object({
  password: z.string().min(1).max(200),
});

const createSeriesSchema = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(400).optional().default(''),
});

const updateSeriesPacksSchema = z.object({
  packIds: z.array(z.string().regex(UUID_RE)).max(50),
});

const createRoomSchema = z.object({
  hostName: z.string().trim().min(1).max(32).default('Ведущий'),
  packId: z.string().regex(UUID_RE).optional(),
  seriesId: z.string().regex(UUID_RE).optional(),
  password: z.string().trim().max(64).optional(),
});

function requireAuth(req: FastifyRequest, reply: FastifyReply, config: AppConfig): boolean {
  if (isAuthorized(req, config)) return true;
  reply.code(401).send({ error: 'Требуется вход для загрузки и управления паками' });
  return false;
}

function safeRemoveMediaDir(mediaRoot: string, packId: string): void {
  if (!UUID_RE.test(packId)) return;
  const resolvedRoot = path.resolve(mediaRoot);
  const target = path.resolve(mediaRoot, packId);
  if (!target.startsWith(resolvedRoot + path.sep)) return;
  fs.rmSync(target, { recursive: true, force: true });
}

export async function registerRoutes(
  app: FastifyInstance,
  deps: {
    config: AppConfig;
    db: AppDatabase;
    engine: GameEngine;
    closeRoom: (code: string) => boolean;
  }
): Promise<void> {
  const { config, db, engine, closeRoom } = deps;

  app.get('/api/health', async () => {
    return { ok: true, status: 'up', timestamp: new Date().toISOString() };
  });

  // ---- Auth ----
  app.get('/api/auth/status', async (req) => {
    return {
      passwordRequired: Boolean(config.uploadPassword),
      authorized: isAuthorized(req, config),
    };
  });

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!config.uploadPassword) {
        return { ok: true, authorized: true };
      }
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Введите пароль' });
      }
      if (!verifyPassword(parsed.data.password, config.uploadPassword)) {
        return reply.code(401).send({ error: 'Неверный пароль' });
      }
      const token = createSessionToken(config.sessionSecret);
      reply.setCookie(config.cookieName, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProd,
        maxAge: 7 * 24 * 60 * 60,
      });
      return { ok: true, authorized: true };
    }
  );

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(config.cookieName, { path: '/' });
    return { ok: true };
  });

  // ---- Packs ----
  app.get('/api/packs', async () => {
    return { packs: db.listPacks() };
  });

  app.post(
    '/api/packs/upload',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (req, reply) => {
      if (!requireAuth(req, reply, config)) return;

      const file = await req.file();
      if (!file) {
        return reply.code(400).send({ error: 'Файл не прикреплён' });
      }

      const lowerName = (file.filename || '').toLowerCase();
      if (!lowerName.endsWith('.siq')) {
        // Drain stream so connection closes cleanly
        file.file.resume();
        return reply.code(400).send({ error: 'Поддерживаются только файлы с расширением .siq' });
      }

      fs.mkdirSync(config.tmpDir, { recursive: true });
      const tmpPath = path.join(config.tmpDir, `${crypto.randomUUID()}.siq`);
      const packId = crypto.randomUUID();

      try {
        await pipeline(file.file, fs.createWriteStream(tmpPath));
        if (file.file.truncated) {
          throw new Error(`Файл превышает лимит ${Math.round(config.maxUploadBytes / 1024 / 1024)} МБ`);
        }

        const parsedPack = await parseAndExtractSiq(tmpPath, packId, config.mediaDir, {
          maxZipEntries: config.maxZipEntries,
          maxSingleFileBytes: config.maxSingleFileBytes,
          maxTotalUncompressedBytes: config.maxTotalUncompressedBytes,
        });

        const summary = db.insertPack(packId, parsedPack);
        return reply.code(201).send({ pack: summary });
      } catch (err) {
        safeRemoveMediaDir(config.mediaDir, packId);
        const message = err instanceof Error ? err.message : 'Не удалось обработать .siq файл';
        return reply.code(400).send({ error: message });
      } finally {
        fs.rmSync(tmpPath, { force: true });
      }
    }
  );

  app.delete('/api/packs/:id', async (req, reply) => {
    if (!requireAuth(req, reply, config)) return;
    const { id } = req.params as { id: string };
    if (!UUID_RE.test(id)) {
      return reply.code(400).send({ error: 'Некорректный ID пакета' });
    }
    const deleted = db.deletePack(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Пакет не найден' });
    }
    safeRemoveMediaDir(config.mediaDir, id);
    return { ok: true };
  });

  // ---- Series ----
  app.get('/api/series', async () => {
    return { series: db.listSeries() };
  });

  app.post('/api/series', async (req, reply) => {
    if (!requireAuth(req, reply, config)) return;
    const parsed = createSeriesSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Укажите название серии' });
    }
    const id = crypto.randomUUID();
    const series = db.createSeries(id, parsed.data.title, parsed.data.description);
    return reply.code(201).send({ series });
  });

  app.put('/api/series/:id/packs', async (req, reply) => {
    if (!requireAuth(req, reply, config)) return;
    const { id } = req.params as { id: string };
    if (!UUID_RE.test(id)) {
      return reply.code(400).send({ error: 'Некорректный ID серии' });
    }
    const parsed = updateSeriesPacksSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Некорректный список паков' });
    }
    const ok = db.updateSeriesPacks(id, parsed.data.packIds);
    if (!ok) {
      return reply.code(404).send({ error: 'Серия не найдена' });
    }
    return { series: db.getSeries(id) };
  });

  app.delete('/api/series/:id', async (req, reply) => {
    if (!requireAuth(req, reply, config)) return;
    const { id } = req.params as { id: string };
    if (!UUID_RE.test(id)) {
      return reply.code(400).send({ error: 'Некорректный ID серии' });
    }
    const deleted = db.deleteSeries(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Серия не найдена' });
    }
    return { ok: true };
  });

  // ---- Rooms ----
  // Only expose active room list to authorized hosts/admins so private room codes aren't leaked.
  app.get('/api/rooms', async (req) => {
    if (!isAuthorized(req, config)) {
      return { rooms: [] };
    }
    return { rooms: engine.listRooms() };
  });

  app.get('/api/rooms/:code/info', async (req, reply) => {
    const { code } = req.params as { code: string };
    const clean = String(code || '').trim().toUpperCase();
    const room = engine.getRoom(clean);
    if (!room) {
      return reply.code(404).send({ error: 'Комната не найдена' });
    }
    return {
      code: room.code,
      hasPassword: Boolean(room.passwordHash),
    };
  });

  app.post(
    '/api/rooms',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const parsed = createRoomSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Некорректные параметры комнаты' });
      }

      const { hostName, packId, seriesId, password } = parsed.data;
      try {
        if (seriesId) {
          const series = db.getSeries(seriesId);
          if (!series || series.packs.length === 0) {
            return reply.code(404).send({ error: 'Серия не найдена или в ней нет паков' });
          }
          const loaded = series.packs
            .map((p) => db.getPack(p.id))
            .filter((p): p is NonNullable<typeof p> => Boolean(p))
            .map((p) => ({ id: p.summary.id, data: p.data }));

          if (loaded.length === 0) {
            return reply.code(404).send({ error: 'Не удалось загрузить паки серии' });
          }
          const { room, hostToken } = engine.createRoom({
            hostName,
            packs: loaded,
            seriesId: series.id,
            seriesTitle: series.title,
            password,
          });
          return reply.code(201).send({ code: room.code, hostToken });
        }

        if (packId) {
          const pack = db.getPack(packId);
          if (!pack) {
            return reply.code(404).send({ error: 'Пакет не найден' });
          }
          const { room, hostToken } = engine.createRoom({
            hostName,
            packs: [{ id: pack.summary.id, data: pack.data }],
            password,
          });
          return reply.code(201).send({ code: room.code, hostToken });
        }

        return reply.code(400).send({ error: 'Выберите пакет или серию игр' });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось создать комнату';
        return reply.code(429).send({ error: message });
      }
    }
  );

  app.delete('/api/rooms/:code', async (req, reply) => {
    if (!requireAuth(req, reply, config)) return;
    const { code } = req.params as { code: string };
    const clean = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(clean)) {
      return reply.code(400).send({ error: 'Некорректный код комнаты' });
    }
    const closed = closeRoom(clean);
    if (!closed) {
      return reply.code(404).send({ error: 'Комната не найдена' });
    }
    return { ok: true };
  });
}
