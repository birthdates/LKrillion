import { NextResponse } from "next/server";
import { count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  diveSessions,
  unlimitedGames,
  unlimitedSessions,
  userUnlimitedHistory,
  users,
} from "@/lib/db/schema";
import {
  AUTH_COOKIE_NAME,
  getAuthenticatedUser,
} from "@/lib/auth/auth";
import { getGuestCookiePlayerId } from "@/lib/auth/player";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { formatShortDate, MS_PER_DAY } from "@/lib/time";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("account_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const [{ locale }, authUser, guestId] = await Promise.all([
    resolveServerI18n(),
    getAuthenticatedUser(),
    getGuestCookiePlayerId(),
  ]);
  const playerId = authUser?.userId ?? guestId;

  const dailyRuns = playerId
    ? await db
        .select()
        .from(diveSessions)
        .where(eq(diveSessions.playerId, playerId))
        .orderBy(desc(diveSessions.date))
        .limit(25)
    : [];

  const unlimitedRuns = playerId
    ? await db
        .select()
        .from(unlimitedSessions)
        .where(eq(unlimitedSessions.playerId, playerId))
        .orderBy(desc(unlimitedSessions.startedAt))
        .limit(25)
    : [];

  const historyCountRows = playerId
    ? await db
        .select({ total: count() })
        .from(userUnlimitedHistory)
        .where(eq(userUnlimitedHistory.playerId, playerId))
    : [];
  const historyCountRow = historyCountRows[0] ?? { total: 0 };

  const poolRows = await db
    .select({ total: count() })
    .from(unlimitedGames);
  const poolRow = poolRows[0] ?? { total: 0 };

  const completedDaily = dailyRuns.filter((r) => r.status === "completed");
  const completedUnlimited = unlimitedRuns.filter(
    (r) => r.status === "completed"
  );

  const bestDaily = completedDaily.reduce(
    (max, r) => Math.max(max, r.totalScore),
    0
  );
  const avgDaily = completedDaily.length
    ? Math.round(
        completedDaily.reduce((s, r) => s + r.totalScore, 0) /
          completedDaily.length
      )
    : 0;

  const bestUnlimited = completedUnlimited.reduce(
    (max, r) => Math.max(max, r.totalScore),
    0
  );
  const avgUnlimited = completedUnlimited.length
    ? Math.round(
        completedUnlimited.reduce((s, r) => s + r.totalScore, 0) /
          completedUnlimited.length
      )
    : 0;

  const now = Date.now();
  const COOLDOWN_MS = 30 * MS_PER_DAY;
  const lastUpdated = authUser?.displayNameUpdatedAt ?? null;
  const isCooldown = Boolean(lastUpdated && now - lastUpdated < COOLDOWN_MS);
  const remainingDays = isCooldown && lastUpdated
    ? Math.ceil((COOLDOWN_MS - (now - lastUpdated)) / MS_PER_DAY)
    : 0;
  const nextAllowedDate = isCooldown && lastUpdated
    ? formatShortDate(lastUpdated + COOLDOWN_MS, locale)
    : null;

  return NextResponse.json({
    googleConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ),
    user: authUser
      ? {
          id: authUser.userId,
          email: authUser.email,
          name: authUser.name,
          displayName: authUser.displayName ?? null,
          activeCallsign: authUser.activeCallsign ?? null,
          displayNameUpdatedAt: lastUpdated,
          displayNameCanChange: !isCooldown,
          displayNameRemainingDays: remainingDays,
          displayNameNextChangeDate: nextAllowedDate,
          avatarUrl: authUser.avatarUrl,
          createdAt: authUser.createdAt,
        }
      : null,
    dailyStats: {
      played: completedDaily.length,
      bestScore: bestDaily,
      bestDepth: bestDaily * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      avgScore: avgDaily,
      recent: dailyRuns.map((r) => ({
        runId: r.runId,
        date: r.date,
        status: r.status,
        score: r.totalScore,
        depth: r.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      })),
    },
    unlimitedStats: {
      played: completedUnlimited.length,
      bestScore: bestUnlimited,
      bestDepth: bestUnlimited * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      avgScore: avgUnlimited,
      historyCount: historyCountRow?.total ?? 0,
      maxHistory: 1000,
      globalPoolCount: poolRow?.total ?? 0,
      recent: unlimitedRuns.map((r) => ({
        runId: r.runId,
        gameId: r.gameId,
        status: r.status,
        score: r.totalScore,
        depth: r.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
        startedAt: r.startedAt,
      })),
    },
  });
}

export async function DELETE(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("account_delete", ip, {
    limit: 5,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const [authUser, guestId, { messages }] = await Promise.all([
    getAuthenticatedUser(),
    getGuestCookiePlayerId(),
    resolveServerI18n(),
  ]);

  if (!authUser && !guestId) {
    return NextResponse.json(
      { error: messages.api.noActiveSession },
      { status: 401 }
    );
  }

  const idsToDelete = new Set<string>();
  if (authUser) idsToDelete.add(authUser.userId);
  if (guestId) idsToDelete.add(guestId);

  for (const pid of idsToDelete) {
    await db.delete(diveSessions).where(eq(diveSessions.playerId, pid));
    await db
      .delete(unlimitedSessions)
      .where(eq(unlimitedSessions.playerId, pid));
    await db
      .delete(userUnlimitedHistory)
      .where(eq(userUnlimitedHistory.playerId, pid));
  }

  if (authUser) {
    await db.delete(users).where(eq(users.id, authUser.userId));
  }

  const res = NextResponse.json({ deleted: true });
  res.cookies.delete(AUTH_COOKIE_NAME);
  res.cookies.delete("krillion_player");
  return res;
}
