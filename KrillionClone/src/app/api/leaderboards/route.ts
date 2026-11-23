import { NextResponse } from "next/server";
import { and, asc, desc, eq, gte, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveResults, diveSessions, duels, users } from "@/lib/db/schema";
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

export interface DuelLeaderboardItem {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  activeCallsign?: string | null;
  wins: number;
  losses: number;
  ties: number;
  totalMatches: number;
  winRate: number;
  totalDepth: number;
  isCurrentUser?: boolean;
}

interface CachedLeaderboardData {
  timeframe: string;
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
  duels: DuelLeaderboardItem[];
}

function computeCutoffDateStr(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

async function computeLeaderboards(timeframe: string = "30d"): Promise<CachedLeaderboardData> {
  const activeDive = await getActiveDive();

  let days = 30;
  if (timeframe === "7d") days = 7;
  else if (timeframe === "1y") days = 365;

  const cutoffDateStr = computeCutoffDateStr(days);
  const cutoffTimestamp = Date.now() - days * 24 * 60 * 60 * 1000;

  // All daily dive dates in chronological order within timeframe
  const allDiveRows = await db
    .select({ date: dailyDives.date })
    .from(dailyDives)
    .orderBy(asc(dailyDives.date));
  const orderedDiveDates = allDiveRows
    .map((r) => r.date)
    .filter((d) => d >= cutoffDateStr);

  // All users who have set a display name
  const namedUsers = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      activeCallsign: users.activeCallsign,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(isNotNull(users.displayName));
  const userNameMap = new Map<string, { displayName: string; activeCallsign: string | null; avatarUrl: string | null }>();
  for (const u of namedUsers) {
    if (u.displayName) {
      userNameMap.set(u.id, { displayName: u.displayName, activeCallsign: u.activeCallsign, avatarUrl: u.avatarUrl });
    }
  }

  // 1. TODAY'S LEADERBOARD (ranked by score on today's active dive)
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

  // Load completed daily sessions for named users within timeframe
  const allCompleted = await db
    .select({
      runId: diveSessions.runId,
      playerId: diveSessions.playerId,
      date: diveSessions.date,
      totalScore: diveSessions.totalScore,
    })
    .from(diveSessions)
    .where(eq(diveSessions.status, "completed"));

  const filteredSessions = allCompleted.filter((s) => s.date >= cutoffDateStr);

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

  for (const s of filteredSessions) {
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

  // 2. BEST AVERAGE LEADERBOARD (within selected timeframe)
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

  // 3. LONGEST ACTIVE STREAK LEADERBOARD (within selected timeframe)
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

  // 4. PERFECT STREAK LEADERBOARD (within selected timeframe)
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

  // 5. DUELS LEADERBOARD (within selected timeframe)
  const completedDuels = await db
    .select()
    .from(duels)
    .where(
      and(
        eq(duels.status, "completed"),
        isNotNull(duels.completedAt),
        gte(duels.completedAt, cutoffTimestamp)
      )
    );

  interface DuelPlayerStats {
    userId: string;
    wins: number;
    losses: number;
    ties: number;
    totalDepth: number;
  }

  const duelStatsMap = new Map<string, DuelPlayerStats>();
  const getOrCreateDuelStats = (userId: string): DuelPlayerStats => {
    let stats = duelStatsMap.get(userId);
    if (!stats) {
      stats = { userId, wins: 0, losses: 0, ties: 0, totalDepth: 0 };
      duelStatsMap.set(userId, stats);
    }
    return stats;
  };

  for (const d of completedDuels) {
    const p1 = getOrCreateDuelStats(d.challengerId);
    p1.totalDepth += Math.abs(d.challengerDepth);

    if (d.opponentId) {
      const p2 = getOrCreateDuelStats(d.opponentId);
      p2.totalDepth += Math.abs(d.opponentDepth ?? 0);

      if (!d.winnerId) {
        p1.ties++;
        p2.ties++;
      } else if (d.winnerId === d.challengerId) {
        p1.wins++;
        p2.losses++;
      } else if (d.winnerId === d.opponentId) {
        p2.wins++;
        p1.losses++;
      }
    }
  }

  const duelList = Array.from(duelStatsMap.values());
  const duelRanked = duelList.map((item) => {
    const u = userNameMap.get(item.userId);
    const total = item.wins + item.losses + item.ties;
    const winRate = total > 0 ? Math.round((item.wins / total) * 100) : 0;
    return {
      userId: item.userId,
      displayName: u?.displayName || "Submariner",
      activeCallsign: u?.activeCallsign || null,
      avatarUrl: u?.avatarUrl || null,
      wins: item.wins,
      losses: item.losses,
      ties: item.ties,
      totalMatches: total,
      winRate,
      totalDepth: item.totalDepth,
    };
  });

  duelRanked.sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    return b.totalDepth - a.totalDepth;
  });

  const duelsData = duelRanked.slice(0, 100).map((p, idx) => ({
    rank: idx + 1,
    ...p,
  }));

  return {
    timeframe,
    diveDate: activeDive?.date ?? null,
    dayNumber: activeDive?.dayNumber ?? 0,
    today,
    average,
    streak,
    perfectStreak,
    duels: duelsData,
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

  const { searchParams } = new URL(req.url);
  const rawTf = searchParams.get("timeframe")?.toLowerCase() || "30d";
  const timeframe = ["7d", "30d", "1y"].includes(rawTf) ? rawTf : "30d";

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

  // Heavy calculation cached per timeframe for 60 seconds
  const cacheKey = `leaderboards:daily:v2:${timeframe}`;
  const cached = await getOrSet(cacheKey, 60, () => computeLeaderboards(timeframe));

  const res = NextResponse.json(
    {
      timeframe: cached.timeframe,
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
      duels: cached.duels.map((r) => ({
        ...r,
        isCurrentUser: authUser?.userId === r.userId,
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
