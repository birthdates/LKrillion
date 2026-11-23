import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { diveResults, diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getPlayerId } from "@/lib/auth/player";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { recordDailyDiveToCrew } from "@/lib/game/crews";
import {
  matchPromptAnswer,
  prewarmPromptAnswers,
  syncSessionState,
} from "@/lib/game/dive-engine";
import {
  formatCanonicalAnswer,
  shouldConfirmCorrection,
} from "@/lib/game/normalize";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { cacheDel } from "@/lib/cache/cache";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(req: Request) {
  const t0 = performance.now();
  const ip = getClientIp(req);

  const [playerId, body, { messages }] = await Promise.all([
    getPlayerId(),
    req.json() as Promise<{
      date?: string;
      runId?: string;
      promptId?: string;
      answer?: string;
      confirmCorrections?: boolean;
      isTimeout?: boolean;
    }>,
    resolveServerI18n(),
  ]);

  if (!playerId) {
    return NextResponse.json(
      { error: messages.api.missingPlayerCookie },
      { status: 401 }
    );
  }

  if (!body.date || !body.runId || !body.promptId) {
    return NextResponse.json(
      { error: messages.api.diveCheckRequiredFields },
      { status: 400 }
    );
  }

  // Run rate-limit check and session+prompts sync concurrently
  const [rl, synced] = await Promise.all([
    checkRateLimit("check_answer", `${ip}:${playerId}`, {
      limit: 15,
      windowSec: 60,
      jailMultiplier: 3,
    }),
    syncSessionState(playerId, body.date, { includeResults: false }),
  ]);

  if (!rl.success) {
    return rateLimitResponse(rl);
  }
  const tSync = performance.now();

  if (!synced || synced.session.runId !== body.runId) {
    return NextResponse.json(
      { error: messages.api.activeDiveSessionNotFound },
      { status: 404 }
    );
  }

  const { session, prompts: divePrompts } = synced;
  if (session.status !== "active") {
    return NextResponse.json(
      { error: messages.api.diveAlreadyCompleted, session },
      { status: 409 }
    );
  }

  const currentPrompt = divePrompts[session.currentRound];
  if (!currentPrompt || currentPrompt.id !== body.promptId) {
    return NextResponse.json(
      {
        error: messages.api.promptMismatch,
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
      { error: messages.api.submissionTooFast },
      { status: 429 }
    );
  }

  const withinDeadline =
    session.roundExpiresAt === null || now <= session.roundExpiresAt + 1500;

  // Prewarm next round's prompt bank in background while evaluating this answer
  const nextPrompt = divePrompts[session.currentRound + 1];
  if (nextPrompt) {
    void prewarmPromptAnswers([nextPrompt.id]);
  }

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
  const tMatch = performance.now();

  const isTimeout = Boolean(body.isTimeout);
  const formattedCanonical = evalResult.matchedCanonical
    ? formatCanonicalAnswer(evalResult.matchedCanonical)
    : null;

  const timingHeader = (tEnd: number) =>
    `sync;dur=${(tSync - t0).toFixed(1)}, match;dur=${(tMatch - tSync).toFixed(1)}, write;dur=${(tEnd - tMatch).toFixed(1)}, total;dur=${(tEnd - t0).toFixed(1)}`;

  if (
    !isTimeout &&
    body.confirmCorrections &&
    formattedCanonical &&
    evalResult.tier !== "miss" &&
    withinDeadline &&
    shouldConfirmCorrection(rawAnswer, formattedCanonical, evalResult.wasFuzzy)
  ) {
    return NextResponse.json(
      {
        needsConfirmation: true,
        suggestedCanonical: formattedCanonical,
        submittedAnswer: rawAnswer,
      },
      { headers: { "Server-Timing": timingHeader(performance.now()) } }
    );
  }

  if (!isTimeout && withinDeadline && rawAnswer.length > 0 && evalResult.tier === "miss") {
    return NextResponse.json(
      {
        rejected: true,
        submittedAnswer: rawAnswer,
      },
      { headers: { "Server-Timing": timingHeader(performance.now()) } }
    );
  }

  const nextRound = session.currentRound + 1;
  const isComplete = nextRound >= divePrompts.length;
  const nextRoundExpiresAt = isComplete
    ? null
    : now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;
  const newTotalScore = session.totalScore + evalResult.score;

  await Promise.all([
    db.insert(diveResults).values({
      runId: session.runId,
      promptId: currentPrompt.id,
      roundIndex: session.currentRound,
      submittedAnswer: rawAnswer,
      matchedCanonical: formattedCanonical,
      tier: evalResult.tier,
      score: evalResult.score,
      submittedAt: now,
    }),
    db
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
      ),
  ]);

  if (isComplete) {
    // Non-blocking post-completion cache invalidation & crew depth update
    const finalDepthMeters = newTotalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
    void (async () => {
      try {
        await cacheDel("leaderboards:daily:v1");
        const authUser = await getAuthenticatedUser();
        if (authUser) {
          await recordDailyDiveToCrew(authUser.userId, finalDepthMeters);
        }
      } catch (crewErr) {
        console.error("Failed to record daily dive to crew:", crewErr);
      }
    })();
  }

  return NextResponse.json(
    {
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
    },
    { headers: { "Server-Timing": timingHeader(performance.now()) } }
  );
}
