import { NextResponse } from "next/server";
import { desc, eq, inArray, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { duels, duelRoundSnapshots, users } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const [authUser, { messages }] = await Promise.all([
    getAuthenticatedUser(),
    resolveServerI18n(),
  ]);
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  const rl = await checkRateLimit("account_duels_get", `${ip}:${authUser.userId}`, {
    limit: 60,
    windowSec: 60,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  try {
    const duelRows = await db
      .select()
      .from(duels)
      .where(or(eq(duels.challengerId, authUser.userId), eq(duels.opponentId, authUser.userId)))
      .orderBy(desc(duels.createdAt))
      .limit(100);

    // Collect opponent user IDs
    const otherUserIds = new Set<string>();
    for (const d of duelRows) {
      if (d.challengerId && d.challengerId !== authUser.userId) otherUserIds.add(d.challengerId);
      if (d.opponentId && d.opponentId !== authUser.userId) otherUserIds.add(d.opponentId);
    }

    const otherUsersMap = new Map<string, { displayName: string | null; avatarUrl: string | null }>();
    if (otherUserIds.size > 0) {
      const userList = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(inArray(users.id, Array.from(otherUserIds)));

      for (const u of userList) {
        otherUsersMap.set(u.id, { displayName: u.displayName, avatarUrl: u.avatarUrl });
      }
    }

    // Get all snapshots for these duels
    const duelIds = duelRows.map((d) => d.id);
    let allSnapshots: Array<typeof duelRoundSnapshots.$inferSelect> = [];
    if (duelIds.length > 0) {
      allSnapshots = await db
        .select()
        .from(duelRoundSnapshots)
        .where(inArray(duelRoundSnapshots.duelId, duelIds));
    }

    const snapshotsByDuel = new Map<string, Array<typeof duelRoundSnapshots.$inferSelect>>();
    for (const snap of allSnapshots) {
      const list = snapshotsByDuel.get(snap.duelId) ?? [];
      list.push(snap);
      snapshotsByDuel.set(snap.duelId, list);
    }

    let wins = 0;
    let losses = 0;
    let ties = 0;

    const formattedDuels = duelRows.map((d) => {
      const isChallenger = d.challengerId === authUser.userId;
      const otherUserId = isChallenger ? d.opponentId : d.challengerId;
      const otherUser = otherUserId ? otherUsersMap.get(otherUserId) : null;

      let outcome: "victory" | "defeat" | "tie" | "pending" | "active" | "expired" = "pending";
      if (d.status === "completed") {
        if (!d.winnerId) {
          outcome = "tie";
          ties++;
        } else if (d.winnerId === authUser.userId) {
          outcome = "victory";
          wins++;
        } else {
          outcome = "defeat";
          losses++;
        }
      } else if (d.status === "expired" || (d.status === "pending" && d.expiresAt < Date.now())) {
        outcome = "expired";
      } else if (d.status === "active") {
        outcome = "active";
      }

      const myDepth = isChallenger ? d.challengerDepth : d.opponentDepth ?? 0;
      const opponentDepth = isChallenger ? d.opponentDepth ?? 0 : d.challengerDepth;
      const myScore = isChallenger ? d.challengerScore : d.opponentScore ?? 0;
      const opponentScore = isChallenger ? d.opponentScore ?? 0 : d.challengerScore;

      // Group snapshots
      const duelSnaps = snapshotsByDuel.get(d.id) ?? [];
      const mySnapshots = duelSnaps
        .filter((s) => s.playerId === authUser.userId)
        .sort((a, b) => a.roundIndex - b.roundIndex);
      const opponentSnapshots = duelSnaps
        .filter((s) => s.playerId !== authUser.userId)
        .sort((a, b) => a.roundIndex - b.roundIndex);

      return {
        id: d.id,
        date: d.date,
        isChallenger,
        outcome,
        status: d.status,
        myDepth,
        opponentDepth,
        myScore,
        opponentScore,
        opponent: {
          id: otherUserId,
          displayName: otherUser?.displayName ?? (otherUserId ? "Anonymous Diver" : "Waiting for Opponent"),
          avatarUrl: otherUser?.avatarUrl ?? null,
        },
        createdAt: d.createdAt,
        completedAt: d.completedAt,
        expiresAt: d.expiresAt,
        mySnapshots: mySnapshots.map((s) => ({
          roundIndex: s.roundIndex,
          submittedAnswer: s.submittedAnswer,
          matchedCanonical: s.matchedCanonical,
          tier: s.tier,
          score: s.score,
        })),
        opponentSnapshots: opponentSnapshots.map((s) => ({
          roundIndex: s.roundIndex,
          submittedAnswer: s.submittedAnswer,
          matchedCanonical: s.matchedCanonical,
          tier: s.tier,
          score: s.score,
        })),
      };
    });

    const completedMatches = wins + losses + ties;
    const winRate = completedMatches > 0 ? Math.round((wins / completedMatches) * 100) : 0;

    return NextResponse.json({
      summary: {
        total: completedMatches,
        wins,
        losses,
        ties,
        winRate,
      },
      duels: formattedDuels,
    });
  } catch (err: any) {
    console.error("[Account/Duels] error:", err);
    return NextResponse.json({ error: messages.api.accountDuelsFailed }, { status: 500 });
  }
}
