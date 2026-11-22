import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { diveResults, diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getPlayerId } from "@/lib/auth/player";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { recordDailyDiveToCrew } from "@/lib/game/crews";
import {
  getDivePrompts,
  matchPromptAnswer,
  syncSessionState,
} from "@/lib/game/dive-engine";
import {
  formatCanonicalAnswer,
  shouldConfirmCorrection,
} from "@/lib/game/normalize";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { cacheDel } from "@/lib/cache/cache";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const playerId = await getPlayerId();
  if (!playerId) {
    return NextResponse.json(
      { error: "Missing player session cookie." },
      { status: 401 }
    );
  }

  // Rate limit: 15 answer checks per minute per IP + playerId (3x = 45 triggers 15-minute auto-jail)
  const rl = await checkRateLimit("check_answer", `${ip}:${playerId}`, {
    limit: 15,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const body = (await req.json()) as {
    date?: string;
    runId?: string;
    promptId?: string;
    answer?: string;
    confirmCorrections?: boolean;
    isTimeout?: boolean;
  };

  if (!body.date || !body.runId || !body.promptId) {
    return NextResponse.json(
      { error: "date, runId, and promptId are required." },
      { status: 400 }
    );
  }

  const synced = await syncSessionState(playerId, body.date);
  if (!synced || synced.session.runId !== body.runId) {
    return NextResponse.json(
      { error: "Active dive session not found." },
      { status: 404 }
    );
  }

  const { session } = synced;
  if (session.status !== "active") {
    return NextResponse.json(
      { error: "Dive is already completed.", session },
      { status: 409 }
    );
  }

  const divePrompts = await getDivePrompts(body.date);
  const currentPrompt = divePrompts[session.currentRound];
  if (!currentPrompt || currentPrompt.id !== body.promptId) {
    return NextResponse.json(
      {
        error: "Prompt does not match current authoritative round.",
        expectedPromptId: currentPrompt?.id ?? null,
        currentRound: session.currentRound,
      },
      { status: 409 }
    );
  }

  const now = Date.now();

  // Sub-second bot protection: physically impossible human typist check (under 300ms from round start)
  if (session.roundStartedAt && now - session.roundStartedAt < 300 && body.answer?.trim()) {
    return NextResponse.json(
      { error: "Submission too fast. Please take a breath." },
      { status: 429 }
    );
  }

  const withinDeadline =
    session.roundExpiresAt === null || now <= session.roundExpiresAt + 1500;

  const rawAnswer = (body.answer ?? "").trim();
  const evalResult =
    withinDeadline && rawAnswer.length > 0
      ? await matchPromptAnswer(
          currentPrompt.id,
          rawAnswer,
          currentPrompt.text,
          currentPrompt.templateKey,
          currentPrompt.paramsJson
        )
      : {
          tier: "miss" as const,
          score: 0,
          matchedCanonical: null,
          wasFuzzy: false,
        };

  const isTimeout = Boolean(body.isTimeout);
  const formattedCanonical = evalResult.matchedCanonical
    ? formatCanonicalAnswer(evalResult.matchedCanonical)
    : null;

  if (
    !isTimeout &&
    body.confirmCorrections &&
    formattedCanonical &&
    evalResult.tier !== "miss" &&
    withinDeadline &&
    shouldConfirmCorrection(rawAnswer, formattedCanonical, evalResult.wasFuzzy)
  ) {
    return NextResponse.json({
      needsConfirmation: true,
      suggestedCanonical: formattedCanonical,
      submittedAnswer: rawAnswer,
    });
  }

  if (!isTimeout && withinDeadline && rawAnswer.length > 0 && evalResult.tier === "miss") {
    return NextResponse.json({
      rejected: true,
      submittedAnswer: rawAnswer,
    });
  }

  const nextRound = session.currentRound + 1;
  const isComplete = nextRound >= divePrompts.length;
  const nextRoundExpiresAt = isComplete
    ? null
    : now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;
  const newTotalScore = session.totalScore + evalResult.score;

  await db.insert(diveResults).values({
    runId: session.runId,
    promptId: currentPrompt.id,
    roundIndex: session.currentRound,
    submittedAnswer: rawAnswer,
    matchedCanonical: formattedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    submittedAt: now,
  });

  await db
    .update(diveSessions)
    .set({
      currentRound: isComplete ? divePrompts.length : nextRound,
      status: isComplete ? "completed" : "active",
      roundStartedAt: isComplete ? null : now,
      roundExpiresAt: nextRoundExpiresAt,
      totalScore: newTotalScore,
      completedAt: isComplete ? now : null,
    })
    .where(
      and(
        eq(diveSessions.runId, session.runId),
        eq(diveSessions.playerId, playerId)
      )
    );

  if (isComplete) {
    await cacheDel("leaderboards:daily:v1");
    // Asynchronously record dive depth to crew weekly meter
    try {
      const authUser = await getAuthenticatedUser();
      if (authUser) {
        const finalDepthMeters = newTotalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
        void recordDailyDiveToCrew(authUser.userId, finalDepthMeters);
      }
    } catch (crewErr) {
      console.error("Failed to record daily dive to crew:", crewErr);
    }
  }

  return NextResponse.json({
    needsConfirmation: false,
    roundIndex: session.currentRound,
    promptId: currentPrompt.id,
    submittedAnswer: rawAnswer,
    matchedCanonical: formattedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    depthMeters: evalResult.score * GAME_CONFIG.DEPTH_METERS_PER_POINT,
    totalScore: newTotalScore,
    totalDepthMeters: newTotalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
    currentRound: isComplete ? divePrompts.length : nextRound,
    roundExpiresAt: nextRoundExpiresAt,
    completed: isComplete,
  });
}
