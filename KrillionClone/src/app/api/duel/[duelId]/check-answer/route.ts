import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  duelRoundSnapshots,
  duels,
  notifications,
  users,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getDivePrompts, matchPromptAnswer } from "@/lib/game/dive-engine";
import { formatCanonicalAnswer, shouldConfirmCorrection } from "@/lib/game/normalize";
import { GAME_CONFIG } from "@/lib/game/constants";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ duelId: string }> }
) {
  const { messages } = await resolveServerI18n();
  const { duelId } = await params;
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: messages.api.signInToPlayDuel },
      { status: 401 }
    );
  }

  const userId = authUser.userId;

  const duelRows = await db
    .select()
    .from(duels)
    .where(eq(duels.id, duelId))
    .limit(1);

  const duel = duelRows[0];
  if (!duel) {
    return NextResponse.json({ error: messages.api.duelNotFound }, { status: 404 });
  }

  if (duel.opponentId !== userId) {
    return NextResponse.json(
      { error: messages.api.notDuelOpponent },
      { status: 403 }
    );
  }

  if (duel.status === "completed") {
    return NextResponse.json(
      { error: messages.api.duelAlreadyCompleted },
      { status: 409 }
    );
  }

  const body = (await req.json()) as {
    roundIndex?: number;
    promptId?: string;
    answer?: string;
    confirmCorrections?: boolean;
    isTimeout?: boolean;
  };

  if (body.roundIndex === undefined || !body.promptId) {
    return NextResponse.json(
      { error: messages.api.invalidBody },
      { status: 400 }
    );
  }

  const divePrompts = await getDivePrompts(duel.date);
  const currentPrompt = divePrompts[body.roundIndex];
  if (!currentPrompt || currentPrompt.id !== body.promptId) {
    return NextResponse.json(
      { error: messages.api.promptMismatch },
      { status: 400 }
    );
  }

  const now = Date.now();
  const rawAnswer = (body.answer ?? "").trim();
  const isTimeout = Boolean(body.isTimeout);

  const evalResult =
    rawAnswer.length > 0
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

  const formattedCanonical = evalResult.matchedCanonical
    ? formatCanonicalAnswer(evalResult.matchedCanonical)
    : null;

  if (
    !isTimeout &&
    body.confirmCorrections &&
    formattedCanonical &&
    evalResult.tier !== "miss" &&
    shouldConfirmCorrection(rawAnswer, formattedCanonical, evalResult.wasFuzzy)
  ) {
    return NextResponse.json({
      needsConfirmation: true,
      suggestedCanonical: formattedCanonical,
      submittedAnswer: rawAnswer,
    });
  }

  if (!isTimeout && rawAnswer.length > 0 && evalResult.tier === "miss") {
    return NextResponse.json({
      rejected: true,
      submittedAnswer: rawAnswer,
    });
  }

  const depthMeters = evalResult.score * GAME_CONFIG.DEPTH_METERS_PER_POINT;

  // Insert round snapshot for opponent
  await db.insert(duelRoundSnapshots).values({
    duelId,
    playerId: userId,
    roundIndex: body.roundIndex,
    promptId: currentPrompt.id,
    submittedAnswer: rawAnswer,
    matchedCanonical: formattedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    depthMeters,
    submittedAt: now,
  });

  const nextRound = body.roundIndex + 1;
  const isComplete = nextRound >= divePrompts.length;

  if (isComplete) {
    // Calculate total opponent score from all 7 snapshots
    const opponentSnapshots = await db
      .select({ score: duelRoundSnapshots.score })
      .from(duelRoundSnapshots)
      .where(
        and(
          eq(duelRoundSnapshots.duelId, duelId),
          eq(duelRoundSnapshots.playerId, userId)
        )
      );

    const totalOpponentScore = opponentSnapshots.reduce(
      (sum, s) => sum + s.score,
      0
    );
    const totalOpponentDepth =
      totalOpponentScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;

    // Determine winner
    let winnerId: string | null = null;
    if (totalOpponentScore > duel.challengerScore) {
      winnerId = userId;
    } else if (duel.challengerScore > totalOpponentScore) {
      winnerId = duel.challengerId;
    }

    // Finalize duel in DB
    await db
      .update(duels)
      .set({
        status: "completed",
        opponentScore: totalOpponentScore,
        opponentDepth: totalOpponentDepth,
        winnerId,
        completedAt: now,
      })
      .where(eq(duels.id, duelId));

    // Fetch player display names for notification text
    const [challengerRows, opponentRows] = await Promise.all([
      db
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, duel.challengerId))
        .limit(1),
      db
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    ]);

    const challengerName = challengerRows[0]?.name ?? "Challenger";
    const opponentName = opponentRows[0]?.name ?? "Opponent";
    const depthDiff = Math.abs(totalOpponentDepth - duel.challengerDepth);
    const notificationLifespan = 3 * 24 * 60 * 60 * 1000; // 3 days unread

    // 1. Notify Challenger
    const challengerWon = winnerId === duel.challengerId;
    const isTie = winnerId === null;
    const challengerTitle = isTie
      ? "🤝 DUEL TIED!"
      : challengerWon
      ? "🏆 DUEL VICTORY!"
      : "💀 DUEL DEFEAT";
    const challengerBody = isTie
      ? `${opponentName} tied your duel at ${duel.challengerDepth}m!`
      : challengerWon
      ? `${opponentName} completed your duel! You won by ${depthDiff.toLocaleString()}m.`
      : `${opponentName} sank ${depthDiff.toLocaleString()}m deeper than you.`;

    await db.insert(notifications).values({
      id: `notif_${crypto.randomBytes(6).toString("hex")}`,
      userId: duel.challengerId,
      type: "duel_completed",
      title: challengerTitle,
      body: challengerBody,
      linkUrl: `/duel/${duelId}`,
      expiresAt: now + notificationLifespan,
      createdAt: now,
    });

    // 2. Notify Opponent
    const opponentWon = winnerId === userId;
    const opponentTitle = isTie
      ? "🤝 DUEL TIED!"
      : opponentWon
      ? "🏆 DUEL VICTORY!"
      : "💀 DUEL DEFEAT";
    const opponentBody = isTie
      ? `You tied ${challengerName} at ${totalOpponentDepth}m!`
      : opponentWon
      ? `You defeated ${challengerName} by ${depthDiff.toLocaleString()}m!`
      : `${challengerName} won by ${depthDiff.toLocaleString()}m.`;

    await db.insert(notifications).values({
      id: `notif_${crypto.randomBytes(6).toString("hex")}`,
      userId,
      type: "duel_completed",
      title: opponentTitle,
      body: opponentBody,
      linkUrl: `/duel/${duelId}`,
      expiresAt: now + notificationLifespan,
      createdAt: now,
    });
  }

  return NextResponse.json({
    needsConfirmation: false,
    roundIndex: body.roundIndex,
    promptId: currentPrompt.id,
    submittedAnswer: rawAnswer,
    matchedCanonical: formattedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    depthMeters,
    nextRound,
    completed: isComplete,
  });
}
