import { cacheGet, cacheSet } from "@/lib/cache/cache";

export const DEFAULT_NEGATIVE_CACHE_TTL_MS = 3_600_000;
export const DEFAULT_NEGATIVE_CACHE_REDIS_TTL_SEC = 86_400;
export const DEFAULT_NEGATIVE_CACHE_MAX_ENTRIES = 10_000;

export interface NegativeMissCacheOptions {
  defaultTtlMs?: number;
  maxEntries?: number;
}

export class NegativeMissCache {
  private readonly store = new Map<string, number>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;

  constructor(options: NegativeMissCacheOptions = {}) {
    this.defaultTtlMs =
      options.defaultTtlMs !== undefined && options.defaultTtlMs > 0
        ? options.defaultTtlMs
        : DEFAULT_NEGATIVE_CACHE_TTL_MS;
    this.maxEntries =
      options.maxEntries !== undefined && options.maxEntries > 0
        ? Math.floor(options.maxEntries)
        : DEFAULT_NEGATIVE_CACHE_MAX_ENTRIES;
  }

  private buildKey(promptId: string, normalizedGuess: string): string {
    return `${promptId}:${normalizedGuess}`;
  }

  private pruneExpired(now: number): void {
    for (const [key, expiresAt] of this.store.entries()) {
      if (now >= expiresAt) {
        this.store.delete(key);
      }
    }
  }

  has(promptId: string, normalizedGuess: string): boolean {
    if (!promptId || !normalizedGuess) return false;

    const key = this.buildKey(promptId, normalizedGuess);
    const expiresAt = this.store.get(key);
    if (expiresAt === undefined) return false;

    if (Date.now() >= expiresAt) {
      this.store.delete(key);
      return false;
    }

    // Refresh LRU position (Map preserves insertion order; delete + set moves to tail)
    this.store.delete(key);
    this.store.set(key, expiresAt);
    return true;
  }

  set(
    promptId: string,
    normalizedGuess: string,
    ttlMs: number = this.defaultTtlMs
  ): void {
    if (!promptId || !normalizedGuess) return;
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) return;

    const key = this.buildKey(promptId, normalizedGuess);
    const now = Date.now();

    // Remove existing entry first so re-insert moves to MRU tail without extra eviction
    this.store.delete(key);

    if (this.store.size >= this.maxEntries) {
      this.pruneExpired(now);
      while (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey === undefined) break;
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, now + ttlMs);
  }

  clear(promptId?: string): void {
    if (!promptId) {
      this.store.clear();
      return;
    }
    const prefix = `${promptId}:`;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  get size(): number {
    this.pruneExpired(Date.now());
    return this.store.size;
  }
}

const defaultNegativeMissCache = new NegativeMissCache();

export function isNegativeCached(
  promptId: string,
  normalizedGuess: string
): boolean {
  return defaultNegativeMissCache.has(promptId, normalizedGuess);
}

export function recordNegativeMiss(
  promptId: string,
  normalizedGuess: string,
  ttlMs?: number
): void {
  defaultNegativeMissCache.set(promptId, normalizedGuess, ttlMs);
}

export function clearNegativeMissCache(promptId?: string): void {
  defaultNegativeMissCache.clear(promptId);
}

export function getNegativeCacheSize(): number {
  return defaultNegativeMissCache.size;
}

function buildRedisNegKey(promptId: string, normalizedGuess: string): string {
  return `negmiss:v1:${promptId}:${normalizedGuess}`;
}

export async function isNegativeCachedAsync(
  promptId: string,
  normalizedGuess: string
): Promise<boolean> {
  if (defaultNegativeMissCache.has(promptId, normalizedGuess)) {
    return true;
  }
  const hit = await cacheGet<boolean>(buildRedisNegKey(promptId, normalizedGuess));
  if (hit) {
    defaultNegativeMissCache.set(promptId, normalizedGuess);
    return true;
  }
  return false;
}

export async function recordNegativeMissAsync(
  promptId: string,
  normalizedGuess: string,
  ttlSec: number = DEFAULT_NEGATIVE_CACHE_REDIS_TTL_SEC
): Promise<void> {
  defaultNegativeMissCache.set(promptId, normalizedGuess, ttlSec * 1000);
  await cacheSet(buildRedisNegKey(promptId, normalizedGuess), true, ttlSec);
}
