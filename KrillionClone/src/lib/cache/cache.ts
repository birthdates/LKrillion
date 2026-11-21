import { isRedisReady, redis } from "./redis";

interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryEntry<unknown>>();
const MAX_MEMORY_ENTRIES = 2000;

function pruneMemoryCache(): void {
  const now = Date.now();
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(key);
    }
  }
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    // Evict oldest 20%
    const keysToDelete = Array.from(memoryCache.keys()).slice(
      0,
      Math.floor(MAX_MEMORY_ENTRIES * 0.2)
    );
    for (const k of keysToDelete) {
      memoryCache.delete(k);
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
        // Populate L1 cache with remaining TTL (default 60s)
        memoryCache.set(key, { value: parsed, expiresAt: now + 60_000 });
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
      const keys = await redis.keys(`${prefix}*`);
      if (keys.length > 0) {
        await redis.del(...keys);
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
