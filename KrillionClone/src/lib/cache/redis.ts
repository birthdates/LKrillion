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

const redisUrl = getRedisUrl();
let isReady = false;

function createRedisClient(): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 5) return null; // Stop retrying if Redis is down
      return Math.min(times * 100, 1000);
    },
  });

  client.on("connect", () => {
    isReady = true;
  });

  client.on("ready", () => {
    isReady = true;
  });

  client.on("error", (err) => {
    isReady = false;
    // Suppress unhandled crash during builds or offline sandbox
    if (process.env.NODE_ENV !== "test") {
      console.warn("[Redis] Connection error (falling back to in-memory cache):", err.message);
    }
  });

  client.on("close", () => {
    isReady = false;
  });

  // Attempt async connection without blocking module load
  client.connect().catch(() => {
    isReady = false;
  });

  return client;
}

export const redis = globalForRedis.__krillionRedis ?? createRedisClient();

if (process.env.NODE_ENV !== "production") {
  globalForRedis.__krillionRedis = redis;
}

export function isRedisReady(): boolean {
  return isReady && redis.status === "ready";
}
