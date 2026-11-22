import { NextResponse } from "next/server";
import { count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  archivedGames,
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

  const authUser = await getAuthenticatedUser();
  const guestId = await getGuestCookiePlayerId();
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

  let userRecord: {
    displayName: string | null;
    displayNameUpdatedAt: number | null;
    activeCallsign: string | null;
  } | null = null;

  if (authUser) {
    const userRows = await db
      .select({
        displayName: users.displayName,
        displayNameUpdatedAt: users.displayNameUpdatedAt,
        activeCallsign: users.activeCallsign,
      })
      .from(users)
      .where(eq(users.id, authUser.userId))
      .limit(1);
    userRecord = userRows[0] ?? null;
  }

  const now = Date.now();
  const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
  const lastUpdated = userRecord?.displayNameUpdatedAt ?? null;
  const isCooldown = Boolean(lastUpdated && now - lastUpdated < COOLDOWN_MS);
  const remainingDays = isCooldown && lastUpdated
    ? Math.ceil((COOLDOWN_MS - (now - lastUpdated)) / (24 * 60 * 60 * 1000))
    : 0;
  const nextAllowedDate = isCooldown && lastUpdated
    ? new Date(lastUpdated + COOLDOWN_MS).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  const savedArchiveRows = authUser
    ? await db
        .select()
        .from(archivedGames)
        .where(eq(archivedGames.userId, authUser.userId))
        .orderBy(desc(archivedGames.savedAt))
        .limit(100)
    : [];

  return NextResponse.json({
    googleConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ),
    user: authUser
      ? {
          id: authUser.userId,
          email: authUser.email,
          name: authUser.name,
          displayName: userRecord?.displayName ?? null,
          activeCallsign: userRecord?.activeCallsign ?? null,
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
    savedArchive: savedArchiveRows.map((g) => ({
      id: g.id,
      mode: g.mode,
      titleLabel: g.titleLabel,
      diveDate: g.diveDate,
      totalScore: g.totalScore,
      depth: g.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      payload: JSON.parse(g.payloadJson),
      savedAt: g.savedAt,
    })),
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

  const authUser = await getAuthenticatedUser();
  const guestId = await getGuestCookiePlayerId();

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
