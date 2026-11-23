import fs from "node:fs";
import path from "node:path";
import Redis from "ioredis";

const globalForRedis = globalThis as unknown as {
  __krillionRedis?: Redis;
};

function getRedisUrl(): string {
  if (process.env.REDIS_URL) return process.env.REDIS_URL;
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const match = content.match(/^REDIS_URL=["']?([^"'\r\n]+)["']?/m);
      if (match) {
        process.env.REDIS_URL = match[1];
        return match[1];
      }
    }
  } catch {}
  return "redis://127.0.0.1:6379";
}

const MAX_RETRIES_PER_REQUEST = 2;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 100;
const RECONNECT_MAX_DELAY_MS = 1000;

const redisUrl = getRedisUrl();
const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

function createRedisClient(): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: MAX_RETRIES_PER_REQUEST,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (isBuildPhase || times > MAX_RECONNECT_ATTEMPTS) return null;
      return Math.min(times * RECONNECT_BASE_DELAY_MS, RECONNECT_MAX_DELAY_MS);
    },
  });

  client.on("error", (err) => {
    // Suppress unhandled crash during builds or offline sandbox
    if (!isBuildPhase && process.env.NODE_ENV !== "test") {
      console.warn(
        "[Redis] Connection error (falling back to in-memory cache):",
        err.message
      );
    }
  });

  if (!isBuildPhase) {
    // Attempt async connection without blocking module load
    client.connect().catch(() => {});
  }

  return client;
}

export const redis = globalForRedis.__krillionRedis ?? createRedisClient();

if (process.env.NODE_ENV !== "production") {
  globalForRedis.__krillionRedis = redis;
}

export function isRedisReady(): boolean {
  return redis.status === "ready";
}
