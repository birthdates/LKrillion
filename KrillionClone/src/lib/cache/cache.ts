import { isRedisReady, redis } from "./redis";

interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryEntry<unknown>>();
const MAX_MEMORY_ENTRIES = 2000;
const EVICTION_RATIO = 0.2;
const L1_POPULATE_TTL_MS = 60_000;
const REDIS_SCAN_BATCH_SIZE = 100;

function pruneMemoryCache(): void {
  const now = Date.now();
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(key);
    }
  }
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    // Evict oldest 20% in insertion order without allocating a copy array
    const toEvict = Math.floor(MAX_MEMORY_ENTRIES * EVICTION_RATIO);
    let evicted = 0;
    for (const k of memoryCache.keys()) {
      if (evicted >= toEvict) break;
      memoryCache.delete(k);
      evicted += 1;
    }
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const now = Date.now();
  // L1 In-Memory check
  const mem = memoryCache.get(key);
  if (mem) {
    if (mem.expiresAt > now) {
      return mem.value as T;
    }
    memoryCache.delete(key);
  }

  // L2 Redis check
  if (isRedisReady()) {
    try {
      const raw = await redis.get(key);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as T;
        // Populate L1 cache with remaining TTL
        memoryCache.set(key, { value: parsed, expiresAt: now + L1_POPULATE_TTL_MS });
        return parsed;
      }
    } catch {
      // Fall through to null if Redis read fails
    }
  }

  return null;
}

export async function cacheSet<T>(
  key: string,
  value: T,
  ttlSeconds: number = 300
): Promise<void> {
  const now = Date.now();
  const expiresAt = now + ttlSeconds * 1000;

  // L1 In-Memory write
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    pruneMemoryCache();
  }
  memoryCache.set(key, { value, expiresAt });

  // L2 Redis write
  if (isRedisReady()) {
    try {
      const serialized = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await redis.set(key, serialized, "EX", ttlSeconds);
      } else {
        await redis.set(key, serialized);
      }
    } catch {
      // Memory cache is already updated
    }
  }
}

export async function cacheDel(key: string): Promise<void> {
  memoryCache.delete(key);
  if (isRedisReady()) {
    try {
      await redis.del(key);
    } catch {
      // ignore
    }
  }
}

export async function cacheDelPrefix(prefix: string): Promise<void> {
  for (const k of memoryCache.keys()) {
    if (k.startsWith(prefix)) {
      memoryCache.delete(k);
    }
  }

  if (isRedisReady()) {
    try {
      const stream = redis.scanStream({
        match: `${prefix}*`,
        count: REDIS_SCAN_BATCH_SIZE,
      });
      for await (const batch of stream as AsyncIterable<string[]>) {
        if (batch.length > 0) {
          await redis.unlink(...batch);
        }
      }
    } catch {
      // ignore
    }
  }
}

/**
 * Cache-aside helper: returns cached value or executes fetcher, caches result, and returns it.
 */
export async function getOrSet<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) {
    return cached;
  }

  const fresh = await fetcher();
  await cacheSet(key, fresh, ttlSeconds);
  return fresh;
}
