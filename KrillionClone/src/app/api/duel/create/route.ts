import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  duelRoundSnapshots,
  duels,
  diveResults,
  diveSessions,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(req: Request) {
  const { messages } = await resolveServerI18n();
  const ip = getClientIp(req);
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: messages.api.signInToCreateDuel },
      { status: 401 }
    );
  }

  const userId = authUser.userId;

  // Rate limit: 10 duel creations per minute per user
  const rl = await checkRateLimit("duel_create", `${ip}:${userId}`, {
    limit: 10,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const body = (await req.json()) as { date?: string; runId?: string };
  if (!body.date || !body.runId) {
    return NextResponse.json(
      { error: messages.api.invalidBody },
      { status: 400 }
    );
  }

  // Verify that the user completed this daily dive
  const sessionRows = await db
    .select()
    .from(diveSessions)
    .where(
      and(
        eq(diveSessions.runId, body.runId),
        eq(diveSessions.playerId, userId),
        eq(diveSessions.date, body.date)
      )
    )
    .limit(1);

  const session = sessionRows[0];
  if (!session || session.status !== "completed") {
    return NextResponse.json(
      { error: messages.api.finishDailyBeforeDuel },
      { status: 400 }
    );
  }

  // Fetch the round results
  const results = await db
    .select()
    .from(diveResults)
    .where(eq(diveResults.runId, body.runId))
    .orderBy(diveResults.roundIndex);

  if (results.length === 0) {
    return NextResponse.json(
      { error: messages.api.noDiveResultsForRun },
      { status: 400 }
    );
  }

  const now = Date.now();
  const expiresAt = now + 12 * 60 * 60 * 1000; // 12 hours from creation
  const duelId = `duel_${crypto.randomBytes(6).toString("hex")}`;
  const totalDepth = session.totalScore * 10;

  // Insert authoritative duel record
  await db.insert(duels).values({
    id: duelId,
    date: body.date,
    challengerId: userId,
    opponentId: null,
    challengerRunId: body.runId,
    challengerScore: session.totalScore,
    challengerDepth: totalDepth,
    status: "pending",
    winnerId: null,
    expiresAt,
    createdAt: now,
  });

  // Snapshot each round result for the opponent's ghost replay
  for (const r of results) {
    await db.insert(duelRoundSnapshots).values({
      duelId,
      playerId: userId,
      roundIndex: r.roundIndex,
      promptId: r.promptId,
      submittedAnswer: r.submittedAnswer,
      matchedCanonical: r.matchedCanonical,
      tier: r.tier,
      score: r.score,
      depthMeters: r.score * 10,
      submittedAt: r.submittedAt,
    });
  }

  const shareUrl = `/duel/${duelId}`;

  return NextResponse.json({
    duelId,
    expiresAt,
    shareUrl,
    challengerScore: session.totalScore,
    challengerDepth: totalDepth,
  });
}
