import { NextResponse } from "next/server";
import { and, eq, or, isNull, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { bannedEntities } from "@/lib/db/schema";
import { isRedisReady, redis } from "@/lib/cache/redis";

export interface RateLimitConfig {
  /** Maximum allowed requests within windowSec */
  limit: number;
  /** Window duration in seconds */
  windowSec: number;
  /** If request count exceeds limit * jailMultiplier, auto-jail client (default: 3) */
  jailMultiplier?: number;
  /** Auto-jail duration in seconds (default: 900 = 15 minutes) */
  jailDurationSec?: number;
}

export interface RateLimitResult {
  success: boolean;
  isJailed: boolean;
  limit: number;
  remaining: number;
  resetSec: number;
  retryAfterSec?: number;
  error?: string;
}

const PERMANENT_BAN_RETRY_AFTER_SEC = 86_400;

const memoryWindows = new Map<string, number[]>();
const memoryJails = new Map<string, number>();
const memoryCleanBans = new Map<string, number>();
const CLEAN_BAN_CACHE_TTL_MS = 60_000;
const MAX_CLEAN_BAN_CACHE_ENTRIES = 5_000;

/**
 * Checks whether an IP or userId is currently in the 15-minute auto-jail or permanently banned.
 */
export async function isEntityBanned(identifier: string): Promise<{
  banned: boolean;
  reason?: string;
  retryAfterSec?: number;
}> {
  const now = Date.now();

  // 1. In-memory jail check
  const memJailUntil = memoryJails.get(identifier);
  if (memJailUntil && memJailUntil > now) {
    return {
      banned: true,
      reason: "Automated rate-limit lockdown (15-minute jail).",
      retryAfterSec: Math.ceil((memJailUntil - now) / 1000),
    };
  }

  // 1b. Short-TTL negative cache for recently verified non-banned entities (avoids DB hit per request)
  const cleanUntil = memoryCleanBans.get(identifier);
  if (cleanUntil && cleanUntil > now) {
    return { banned: false };
  }

  // 2. Redis jail check
  if (isRedisReady()) {
    try {
      const ttl = await redis.ttl(`lkrillion:jail:${identifier}`);
      if (ttl > 0) {
        memoryJails.set(identifier, now + ttl * 1000);
        return {
          banned: true,
          reason: "Automated rate-limit lockdown (15-minute jail).",
          retryAfterSec: ttl,
        };
      }
    } catch {
      // fallback to DB check
    }
  }

  // 3. PostgreSQL persistent ban table check
  try {
    const match = await db.query.bannedEntities.findFirst({
      where: and(
        eq(bannedEntities.identifier, identifier),
        or(
          isNull(bannedEntities.expiresAt),
          gt(bannedEntities.expiresAt, now)
        )
      ),
    });

    if (match) {
      const retryAfter = match.expiresAt
        ? Math.ceil((match.expiresAt - now) / 1000)
        : PERMANENT_BAN_RETRY_AFTER_SEC;
      memoryJails.set(identifier, now + retryAfter * 1000);
      return {
        banned: true,
        reason: match.reason,
        retryAfterSec: retryAfter,
      };
    }

    if (memoryCleanBans.size >= MAX_CLEAN_BAN_CACHE_ENTRIES) {
      memoryCleanBans.clear();
    }
    memoryCleanBans.set(identifier, now + CLEAN_BAN_CACHE_TTL_MS);
  } catch {
    // If DB check fails, don't crash
  }

  return { banned: false };
}

/**
 * Triggers a 15-minute lockdown jail for an abusive client.
 */
export async function jailEntity(
  identifier: string,
  type: "ip" | "user",
  reason: string,
  durationSec: number = 900
): Promise<void> {
  const now = Date.now();
  const expiresAt = now + durationSec * 1000;

  // L1 Memory
  memoryCleanBans.delete(identifier);
  memoryJails.set(identifier, expiresAt);

  // L2 Redis
  if (isRedisReady()) {
    try {
      await redis.set(`lkrillion:jail:${identifier}`, reason, "EX", durationSec);
    } catch {
      // ignore
    }
  }

  // Persistent PostgreSQL record
  try {
    await db
      .insert(bannedEntities)
      .values({
        identifier,
        type,
        reason,
        bannedAt: now,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: bannedEntities.identifier,
        set: {
          reason,
          bannedAt: now,
          expiresAt,
        },
      });
  } catch (err) {
    console.warn("[RateLimit] Failed to persist jail record in DB:", err);
  }
}

/**
 * Sliding Window rate limiter with 15-minute Auto-Jail when hitting 3x the limit.
 */
export async function checkRateLimit(
  key: string,
  identifier: string,
  config: RateLimitConfig
): Promise<RateLimitResult> {
  const {
    limit,
    windowSec,
    jailMultiplier = 3,
    jailDurationSec = 900,
  } = config;

  // 1. Check if already jailed / banned
  const banStatus = await isEntityBanned(identifier);
  if (banStatus.banned) {
    return {
      success: false,
      isJailed: true,
      limit,
      remaining: 0,
      resetSec: banStatus.retryAfterSec ?? 900,
      retryAfterSec: banStatus.retryAfterSec ?? 900,
      error:
        banStatus.reason ??
        "SECURITY OVERHEAT: 15-MINUTE SYSTEM LOCKDOWN ENGAGED. TRY AGAIN LATER.",
    };
  }

  const now = Date.now();
  const windowMs = windowSec * 1000;
  const redisKey = `lkrillion:rl:${key}:${identifier}`;

  // 2. Redis Sliding Window implementation
  if (isRedisReady()) {
    try {
      const clearBefore = now - windowMs;
      const pipeline = redis.pipeline();
      pipeline.zremrangebyscore(redisKey, 0, clearBefore);
      pipeline.zadd(redisKey, now, `${now}-${Math.random()}`);
      pipeline.zcard(redisKey);
      pipeline.expire(redisKey, windowSec);

      const results = await pipeline.exec();
      const count = (results?.[2]?.[1] as number) ?? 1;

      // Check 3x Auto-Jail threshold
      if (count >= limit * jailMultiplier) {
        await jailEntity(
          identifier,
          identifier.includes(".") || identifier.includes(":") ? "ip" : "user",
          `Automated rate-limit lockdown: ${count} reqs in ${windowSec}s on ${key} (threshold ${limit * jailMultiplier})`,
          jailDurationSec
        );
        return {
          success: false,
          isJailed: true,
          limit,
          remaining: 0,
          resetSec: jailDurationSec,
          retryAfterSec: jailDurationSec,
          error:
            "CRITICAL OVERHEAT: 3X RATE LIMIT EXCEEDED. 15-MINUTE LOCKDOWN ENGAGED.",
        };
      }

      // Check normal rate limit
      if (count > limit) {
        return {
          success: false,
          isJailed: false,
          limit,
          remaining: 0,
          resetSec: windowSec,
          retryAfterSec: windowSec,
          error: "Too many requests. Please slow down and try again.",
        };
      }

      return {
        success: true,
        isJailed: false,
        limit,
        remaining: Math.max(0, limit - count),
        resetSec: windowSec,
      };
    } catch {
      // Redis failed, fall through to in-memory sliding window
    }
  }

  // 3. In-memory sliding window fallback
  const timestamps = (memoryWindows.get(redisKey) ?? []).filter(
    (t) => t > now - windowMs
  );
  timestamps.push(now);
  memoryWindows.set(redisKey, timestamps);
  const count = timestamps.length;

  if (count >= limit * jailMultiplier) {
    await jailEntity(
      identifier,
      identifier.includes(".") || identifier.includes(":") ? "ip" : "user",
      `Automated rate-limit lockdown: ${count} reqs in ${windowSec}s on ${key} (threshold ${limit * jailMultiplier})`,
      jailDurationSec
    );
    return {
      success: false,
      isJailed: true,
      limit,
      remaining: 0,
      resetSec: jailDurationSec,
      retryAfterSec: jailDurationSec,
      error:
        "CRITICAL OVERHEAT: 3X RATE LIMIT EXCEEDED. 15-MINUTE LOCKDOWN ENGAGED.",
    };
  }

  if (count > limit) {
    return {
      success: false,
      isJailed: false,
      limit,
      remaining: 0,
      resetSec: windowSec,
      retryAfterSec: windowSec,
      error: "Too many requests. Please slow down.",
    };
  }

  return {
    success: true,
    isJailed: false,
    limit,
    remaining: Math.max(0, limit - count),
    resetSec: windowSec,
  };
}

/**
 * Creates a standard HTTP 429 response with appropriate security headers.
 */
export function rateLimitResponse(result: RateLimitResult): NextResponse {
  const retryAfter = result.retryAfterSec ?? result.resetSec ?? 60;
  return NextResponse.json(
    {
      error: result.error ?? "Too many requests. Please slow down.",
      isJailed: result.isJailed,
      retryAfter,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfter),
        "RateLimit-Limit": String(result.limit),
        "RateLimit-Remaining": String(result.remaining),
        "RateLimit-Reset": String(result.resetSec),
      },
    }
  );
}
