import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import { loadConfig } from './config.js';
import { AppDatabase } from './db.js';
import { GameEngine } from './gameEngine.js';
import { registerRoutes } from './routes.js';
import { registerSocketHandlers } from './socket.js';

async function main() {
  const config = loadConfig();

  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.mediaDir, { recursive: true });
  fs.mkdirSync(config.tmpDir, { recursive: true });

  const db = new AppDatabase(config.dbPath);
  const engine = new GameEngine();

  const app = Fastify({
    logger: {
      level: config.isProd ? 'info' : 'debug',
    },
    trustProxy: true, // Required behind Traefik / Dokploy
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(cookie);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(rateLimit, {
    global: false,
  });

  await app.register(multipart, {
    limits: {
      files: 1,
      fileSize: config.maxUploadBytes,
      fields: 5,
    },
  });

  // Serve extracted pack media with immutable cache & nosniff
  await app.register(fastifyStatic, {
    root: config.mediaDir,
    prefix: '/media/',
    decorateReply: false,
    setHeaders(res) {
      res.header('Cache-Control', 'public, max-age=31536000, immutable');
      res.header('X-Content-Type-Options', 'nosniff');
    },
  });

  let closeRoomFn: (code: string) => boolean = (code) => engine.deleteRoom(code);

  await registerRoutes(app, {
    config,
    db,
    engine,
    closeRoom: (code) => closeRoomFn(code),
  });

  // Serve built React SPA in production (single container!)
  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    await app.register(fastifyStatic, {
      root: clientDist,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/media/')) {
        reply.code(404).send({ error: 'Не найдено' });
        return;
      }
      reply.sendFile('index.html');
    });
  }

  // Attach Socket.IO directly to Fastify's underlying HTTP server
  const io = new SocketIOServer(app.server, {
    cors: config.isProd ? undefined : { origin: true, credentials: true },
    maxHttpBufferSize: 1e6,
    pingInterval: 10000,
    pingTimeout: 10000,
  });

  const { closeRoom } = registerSocketHandlers(io, engine);
  closeRoomFn = closeRoom;

  // Periodic cleanup of abandoned rooms every 30 min
  const cleanupTimer = setInterval(() => {
    const removed = engine.cleanupStaleRooms();
    if (removed > 0) {
      app.log.info({ removed }, 'Cleaned up stale rooms');
    }
  }, 30 * 60 * 1000);
  cleanupTimer.unref();

  const shutdown = async () => {
    clearInterval(cleanupTimer);
    io.close();
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.port, host: '0.0.0.0' });

  if (!config.uploadPassword && config.isProd) {
    app.log.warn('UPLOAD_PASSWORD is not set in production — uploads are currently unlocked!');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
