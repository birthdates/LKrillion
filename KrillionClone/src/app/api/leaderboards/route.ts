import { NextResponse } from "next/server";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveResults, diveSessions, users } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getActiveDive } from "@/lib/game/dive-engine";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getOrSet } from "@/lib/cache/cache";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

function longestConsecutiveRun(
  qualifyingDates: Set<string>,
  orderedAllDates: string[]
): { longest: number; current: number } {
  let longest = 0;
  let running = 0;
  for (const d of orderedAllDates) {
    if (qualifyingDates.has(d)) {
      running += 1;
      if (running > longest) longest = running;
    } else {
      running = 0;
    }
  }

  let current = 0;
  for (let i = orderedAllDates.length - 1; i >= 0; i--) {
    if (qualifyingDates.has(orderedAllDates[i])) {
      current += 1;
    } else {
      break;
    }
  }

  return { longest, current };
}

interface CachedLeaderboardData {
  diveDate: string | null;
  dayNumber: number;
  today: {
    rank: number;
    playerId: string;
    displayName: string;
    activeCallsign?: string | null;
    score: number;
    depth: number;
  }[];
  average: {
    rank: number;
    playerId: string;
    displayName: string;
    activeCallsign?: string | null;
    avgScore: number;
    avgDepth: number;
    played: number;
    bestScore: number;
  }[];
  streak: {
    rank: number;
    playerId: string;
    displayName: string;
    activeCallsign?: string | null;
    longestStreak: number;
    currentStreak: number;
    played: number;
  }[];
  perfectStreak: {
    rank: number;
    playerId: string;
    displayName: string;
    activeCallsign?: string | null;
    longestStreak: number;
    currentStreak: number;
    perfectGames: number;
  }[];
}

async function computeLeaderboards(): Promise<CachedLeaderboardData> {
  const activeDive = await getActiveDive();

  // All daily dive dates in chronological order
  const allDiveRows = await db
    .select({ date: dailyDives.date })
    .from(dailyDives)
    .orderBy(asc(dailyDives.date));
  const orderedDiveDates = allDiveRows.map((r) => r.date);

  // All users who have set a display name
  const namedUsers = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      activeCallsign: users.activeCallsign,
    })
    .from(users)
    .where(isNotNull(users.displayName));
  const userNameMap = new Map<string, { displayName: string; activeCallsign: string | null }>();
  for (const u of namedUsers) {
    if (u.displayName) {
      userNameMap.set(u.id, {
        displayName: u.displayName,
        activeCallsign: u.activeCallsign,
      });
    }
  }

  // 1. TODAY'S LEADERBOARD (active daily dive, completed runs)
  const todayRows = activeDive
    ? await db
        .select({
          playerId: diveSessions.playerId,
          totalScore: diveSessions.totalScore,
          completedAt: diveSessions.completedAt,
        })
        .from(diveSessions)
        .where(
          and(
            eq(diveSessions.date, activeDive.date),
            eq(diveSessions.status, "completed")
          )
        )
        .orderBy(desc(diveSessions.totalScore), asc(diveSessions.completedAt))
    : [];

  const today = todayRows
    .filter((r) => userNameMap.has(r.playerId))
    .slice(0, 50)
    .map((r, idx) => {
      const u = userNameMap.get(r.playerId)!;
      return {
        rank: idx + 1,
        playerId: r.playerId,
        displayName: u.displayName,
        activeCallsign: u.activeCallsign,
        score: r.totalScore,
        depth: r.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      };
    });

  // Load all completed daily sessions for named users
  const allCompleted = await db
    .select({
      runId: diveSessions.runId,
      playerId: diveSessions.playerId,
      date: diveSessions.date,
      totalScore: diveSessions.totalScore,
    })
    .from(diveSessions)
    .where(eq(diveSessions.status, "completed"));

  const allResults = await db
    .select({
      runId: diveResults.runId,
      score: diveResults.score,
    })
    .from(diveResults);

  const runResultsMap = new Map<string, number[]>();
  for (const r of allResults) {
    const arr = runResultsMap.get(r.runId) ?? [];
    arr.push(r.score);
    runResultsMap.set(r.runId, arr);
  }

  interface UserAgg {
    displayName: string;
    activeCallsign: string | null;
    scores: number[];
    activeDates: Set<string>;
    perfectDates: Set<string>;
  }

  const perUser = new Map<string, UserAgg>();

  for (const s of allCompleted) {
    const u = userNameMap.get(s.playerId);
    if (!u) continue;

    let agg = perUser.get(s.playerId);
    if (!agg) {
      agg = {
        displayName: u.displayName,
        activeCallsign: u.activeCallsign,
        scores: [],
        activeDates: new Set(),
        perfectDates: new Set(),
      };
      perUser.set(s.playerId, agg);
    }

    agg.scores.push(s.totalScore);

    if (s.totalScore > 0) {
      agg.activeDates.add(s.date);
    }

    const roundScores = runResultsMap.get(s.runId) ?? [];
    if (
      roundScores.length >= GAME_CONFIG.ROUNDS_PER_DAY &&
      roundScores.every((sc) => sc > 0)
    ) {
      agg.perfectDates.add(s.date);
    }
  }

  // 2. BEST AVERAGE LEADERBOARD
  const average = Array.from(perUser.entries())
    .filter(([, agg]) => agg.scores.length > 0)
    .map(([playerId, agg]) => {
      const sum = agg.scores.reduce((a, b) => a + b, 0);
      const avgScore = Math.round(sum / agg.scores.length);
      const bestScore = Math.max(...agg.scores);
      return {
        playerId,
        displayName: agg.displayName,
        activeCallsign: agg.activeCallsign,
        avgScore,
        avgDepth: avgScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
        played: agg.scores.length,
        bestScore,
      };
    })
    .sort((a, b) => b.avgScore - a.avgScore || b.played - a.played)
    .slice(0, 50)
    .map((entry, idx) => ({
      rank: idx + 1,
      playerId: entry.playerId,
      displayName: entry.displayName,
      activeCallsign: entry.activeCallsign,
      avgScore: entry.avgScore,
      avgDepth: entry.avgDepth,
      played: entry.played,
      bestScore: entry.bestScore,
    }));

  // 3. LONGEST ACTIVE STREAK LEADERBOARD
  const streak = Array.from(perUser.entries())
    .map(([playerId, agg]) => {
      const { longest, current } = longestConsecutiveRun(
        agg.activeDates,
        orderedDiveDates
      );
      return {
        playerId,
        displayName: agg.displayName,
        activeCallsign: agg.activeCallsign,
        longestStreak: longest,
        currentStreak: current,
        played: agg.activeDates.size,
      };
    })
    .filter((e) => e.longestStreak > 0)
    .sort((a, b) => b.longestStreak - a.longestStreak || b.currentStreak - a.currentStreak)
    .slice(0, 50)
    .map((entry, idx) => ({
      rank: idx + 1,
      playerId: entry.playerId,
      displayName: entry.displayName,
      activeCallsign: entry.activeCallsign,
      longestStreak: entry.longestStreak,
      currentStreak: entry.currentStreak,
      played: entry.played,
    }));

  // 4. PERFECT STREAK LEADERBOARD
  const perfectStreak = Array.from(perUser.entries())
    .map(([playerId, agg]) => {
      const { longest, current } = longestConsecutiveRun(
        agg.perfectDates,
        orderedDiveDates
      );
      return {
        playerId,
        displayName: agg.displayName,
        activeCallsign: agg.activeCallsign,
        longestStreak: longest,
        currentStreak: current,
        perfectGames: agg.perfectDates.size,
      };
    })
    .filter((e) => e.longestStreak > 0)
    .sort((a, b) => b.longestStreak - a.longestStreak || b.perfectGames - a.perfectGames)
    .slice(0, 50)
    .map((entry, idx) => ({
      rank: idx + 1,
      playerId: entry.playerId,
      displayName: entry.displayName,
      activeCallsign: entry.activeCallsign,
      longestStreak: entry.longestStreak,
      currentStreak: entry.currentStreak,
      perfectGames: entry.perfectGames,
    }));

  return {
    diveDate: activeDive?.date ?? null,
    dayNumber: activeDive?.dayNumber ?? 0,
    today,
    average,
    streak,
    perfectStreak,
  };
}

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("leaderboards_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const authUser = await getAuthenticatedUser();
  let currentUserRecord: { id: string; displayName: string | null } | null = null;
  if (authUser) {
    const rows = await db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, authUser.userId))
      .limit(1);
    if (rows[0]) currentUserRecord = rows[0];
  }

  // Heavy calculation cached for 60 seconds
  const cached = await getOrSet("leaderboards:daily:v1", 60, computeLeaderboards);

  const res = NextResponse.json(
    {
      diveDate: cached.diveDate,
      dayNumber: cached.dayNumber,
      currentUser: {
        isLoggedIn: Boolean(authUser),
        hasDisplayName: Boolean(currentUserRecord?.displayName),
        displayName: currentUserRecord?.displayName ?? null,
      },
      today: cached.today.map((r) => ({
        ...r,
        isCurrentUser: authUser?.userId === r.playerId,
      })),
      average: cached.average.map((r) => ({
        ...r,
        isCurrentUser: authUser?.userId === r.playerId,
      })),
      streak: cached.streak.map((r) => ({
        ...r,
        isCurrentUser: authUser?.userId === r.playerId,
      })),
      perfectStreak: cached.perfectStreak.map((r) => ({
        ...r,
        isCurrentUser: authUser?.userId === r.playerId,
      })),
    },
    {
      headers: {
        "Cache-Control": "no-cache, must-revalidate",
      },
    }
  );

  return res;
}
