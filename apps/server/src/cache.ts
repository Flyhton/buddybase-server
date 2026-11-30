import Redis from 'ioredis';
import RedisMock from 'ioredis-mock';
import { config, isTest } from './config.js';

export type CacheClient = Redis;

export const cache: CacheClient = isTest
  ? (new RedisMock() as unknown as Redis)
  : new Redis(config.redisUrl, { lazyConnect: false, maxRetriesPerRequest: 2 });

export function sessionKey(tokenHash: string): string {
  return `session:${tokenHash}`;
}

export function presenceKey(accountId: string): string {
  return `presence:${accountId}`;
}

export function usageKey(accountId: string, day: string): string {
  return `usage:${accountId}:${day}`;
}

export function liveKey(connectionId: string): string {
  return `live:${connectionId}`;
}
