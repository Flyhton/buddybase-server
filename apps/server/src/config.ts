import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../.env') });

export const isTest = process.env.NODE_ENV === 'test';

function corsOrigins(): string[] {
  const fallback = [
    'http://localhost:5173',
    'http://localhost:5174',
    'tauri://localhost',
    'http://tauri.localhost',
  ];
  const configured = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return configured.length ? configured : fallback;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://kidsplace:kidsplace@localhost:5432/kidsplace',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  sessionTtlSeconds: 7 * 24 * 60 * 60,
  pepper: process.env.SESSION_PEPPER ?? 'dev-pepper-change-me',
  /** Erlaubte Browser-/Tauri-Origins, kommasepariert in CORS_ORIGINS. */
  corsOrigins: corsOrigins(),
  /** Prüfintervall der harten Zeitlimit-Durchsetzung (ms). */
  enforcementIntervalMs: Number(process.env.ENFORCEMENT_INTERVAL_MS ?? 10_000),
  livekit: {
    url: process.env.LIVEKIT_URL ?? '',
    // Basis-URL fuer die Twirp-API (ohne /livekit-Pfad, der Client nutzt url).
    apiUrl: process.env.LIVEKIT_API_URL ?? (process.env.LIVEKIT_URL ?? '').replace(/\/livekit\/?$/, ''),
    apiKey: process.env.LIVEKIT_API_KEY ?? '',
    apiSecret: process.env.LIVEKIT_API_SECRET ?? '',
  },
};
