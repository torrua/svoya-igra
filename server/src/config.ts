import path from 'node:path';
import crypto from 'node:crypto';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isProd: boolean;
  dataDir: string;
  mediaDir: string;
  tmpDir: string;
  dbPath: string;
  uploadPassword: string;
  sessionSecret: string;
  maxUploadBytes: number;
  maxZipEntries: number;
  maxSingleFileBytes: number;
  maxTotalUncompressedBytes: number;
  cookieName: string;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const port = Math.min(65535, Math.max(1, Number(process.env.PORT || 3000) || 3000));
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
  const uploadPassword = (process.env.UPLOAD_PASSWORD || '').trim();
  const envSecret = (process.env.SESSION_SECRET || '').trim();

  // In production always use provided secret or derive stably from password/random (never weak constant).
  const sessionSecret =
    envSecret.length >= 16
      ? envSecret
      : crypto.randomBytes(32).toString('hex');

  const maxUploadMb = Math.min(500, Math.max(1, Number(process.env.MAX_UPLOAD_MB || 100) || 100));

  return {
    port,
    nodeEnv,
    isProd,
    dataDir,
    mediaDir: path.join(dataDir, 'media'),
    tmpDir: path.join(dataDir, 'tmp'),
    dbPath: path.join(dataDir, 'app.db'),
    uploadPassword,
    sessionSecret,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    maxZipEntries: 1000,
    maxSingleFileBytes: 50 * 1024 * 1024,
    maxTotalUncompressedBytes: 350 * 1024 * 1024,
    cookieName: 'svoya_admin',
  };
}
