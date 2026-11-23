import { NextResponse } from "next/server";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { duels, users } from "@/lib/db/schema";
import { getOrSet } from "@/lib/cache/cache";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const { messages } = await resolveServerI18n();
  const ip = getClientIp(req);
  const rl = await checkRateLimit("leaderboards_duels_read", ip, {
    limit: 60,
    windowSec: 60,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const { searchParams } = new URL(req.url);
  const timeframe = (searchParams.get("timeframe") || "30d").toLowerCase();

  let horizonMs = 30 * 24 * 60 * 60 * 1000;
  if (timeframe === "7d") {
    horizonMs = 7 * 24 * 60 * 60 * 1000;
  } else if (timeframe === "1y") {
    horizonMs = 365 * 24 * 60 * 60 * 1000;
  }

  const cutoff = Date.now() - horizonMs;
  const cacheKey = `leaderboards:duels:${timeframe}`;

  try {
    const leaderboard = await getOrSet(cacheKey, 60, async () => {
      // Fetch all completed duels within the timeframe
      const completedDuels = await db
        .select()
        .from(duels)
        .where(
          and(
            eq(duels.status, "completed"),
            isNotNull(duels.completedAt),
            gte(duels.completedAt, cutoff)
          )
        );

      // Aggregate wins, losses, ties, total depth per user
      interface PlayerStats {
        userId: string;
        wins: number;
        losses: number;
        ties: number;
        totalDepth: number;
      }

      const statsMap = new Map<string, PlayerStats>();

      const getOrCreate = (userId: string): PlayerStats => {
        let stats = statsMap.get(userId);
        if (!stats) {
          stats = { userId, wins: 0, losses: 0, ties: 0, totalDepth: 0 };
          statsMap.set(userId, stats);
        }
        return stats;
      };

      for (const d of completedDuels) {
        const p1 = getOrCreate(d.challengerId);
        p1.totalDepth += Math.abs(d.challengerDepth);

        if (d.opponentId) {
          const p2 = getOrCreate(d.opponentId);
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

      // Convert to array and filter players with at least 1 win or match
      const list = Array.from(statsMap.values());
      if (list.length === 0) {
        return [];
      }

      // Fetch user profile info
      const userIds = list.map((s) => s.userId);
      const userRows = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(inArray(users.id, userIds));

      const userInfoMap = new Map(userRows.map((u) => [u.id, u]));

      // Format & calculate win rates
      const ranked = list.map((item) => {
        const u = userInfoMap.get(item.userId);
        const total = item.wins + item.losses + item.ties;
        const winRate = total > 0 ? Math.round((item.wins / total) * 100) : 0;
        return {
          userId: item.userId,
          displayName: u?.displayName || "Submariner",
          avatarUrl: u?.avatarUrl || null,
          wins: item.wins,
          losses: item.losses,
          ties: item.ties,
          totalMatches: total,
          winRate,
          totalDepth: item.totalDepth,
        };
      });

      // Sort: wins DESC, winRate DESC, totalDepth DESC
      ranked.sort((a, b) => {
        if (b.wins !== a.wins) return b.wins - a.wins;
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        return b.totalDepth - a.totalDepth;
      });

      return ranked.slice(0, 100).map((p, idx) => ({
        rank: idx + 1,
        ...p,
      }));
    });

    return NextResponse.json({
      timeframe,
      leaderboard,
    });
  } catch (err: any) {
    console.error("[Leaderboards/Duels] error:", err);
    return NextResponse.json({ error: messages.api.duelLeaderboardFailed }, { status: 500 });
  }
}
