import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  unlimitedAnswers,
  unlimitedPrompts,
  unlimitedResults,
  unlimitedSessions,
} from "@/lib/db/schema";
import { GAME_CONFIG, TIERS, TierId } from "@/lib/constants";
import { getPlayerId } from "@/lib/player";
import { findBestAnswerMatch, normalizeAnswer } from "@/lib/normalize";
import { matchDatasetPrompt } from "@/lib/dataset-matcher";
import { judgeAnswerWithGemini } from "@/lib/gemini-judge";

async function matchUnlimitedAnswer(
  promptId: string,
  rawAnswer: string,
  promptText: string,
  templateKey?: string | null,
  paramsJson?: string | null
): Promise<{
  tier: TierId;
  score: number;
  matchedCanonical: string | null;
  wasFuzzy: boolean;
}> {
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) {
    return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
  }

  if (templateKey) {
    const dsMatch = await matchDatasetPrompt(templateKey, paramsJson, rawAnswer);
    if (dsMatch) {
      return dsMatch;
    }
  }

  const candidates = await db
    .select()
    .from(unlimitedAnswers)
    .where(eq(unlimitedAnswers.promptId, promptId))
    .all();

  const localMatch = findBestAnswerMatch(rawAnswer, candidates);
  if (localMatch) {
    return {
      tier: localMatch.row.tier as TierId,
      score: localMatch.row.score,
      matchedCanonical: localMatch.row.canonical,
      wasFuzzy: localMatch.wasFuzzy,
    };
  }

  const judged = await judgeAnswerWithGemini(promptText, rawAnswer);
  if (judged) {
    const score = TIERS[judged.tier].score;
    const canonNorm = normalizeAnswer(judged.canonical);
    const aliases = canonNorm !== norm ? [rawAnswer.trim()] : [];

    await db.insert(unlimitedAnswers).values({
      promptId,
      canonical: judged.canonical,
      normalized: canonNorm || norm,
      aliasesJson: JSON.stringify(aliases),
      tier: judged.tier,
      score,
    });

    return {
      tier: judged.tier,
      score,
      matchedCanonical: judged.canonical,
      wasFuzzy: canonNorm !== norm && canonNorm.length >= 5,
    };
  }

  return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
}

export async function POST(req: Request) {
  const playerId = await getPlayerId();
  if (!playerId) {
    return NextResponse.json(
      { error: "Missing player session." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as {
    runId?: string;
    promptId?: string;
    answer?: string;
    confirmCorrections?: boolean;
  };

  if (!body.runId || !body.promptId) {
    return NextResponse.json(
      { error: "runId and promptId are required." },
      { status: 400 }
    );
  }

  const session = await db
    .select()
    .from(unlimitedSessions)
    .where(
      and(
        eq(unlimitedSessions.runId, body.runId),
        eq(unlimitedSessions.playerId, playerId)
      )
    )
    .get();

  if (!session || session.status !== "active") {
    return NextResponse.json(
      { error: "Active unlimited session not found." },
      { status: 404 }
    );
  }

  const gamePrompts = await db
    .select()
    .from(unlimitedPrompts)
    .where(eq(unlimitedPrompts.gameId, session.gameId))
    .orderBy(asc(unlimitedPrompts.roundIndex))
    .all();

  const currentPrompt = gamePrompts[session.currentRound];
  if (!currentPrompt || currentPrompt.id !== body.promptId) {
    return NextResponse.json(
      { error: "Prompt does not match current round." },
      { status: 409 }
    );
  }

  const now = Date.now();
  const withinDeadline =
    session.roundExpiresAt === null || now <= session.roundExpiresAt + 1500;
  const rawAnswer = (body.answer ?? "").trim();

  const evalResult =
    withinDeadline && rawAnswer.length > 0
      ? await matchUnlimitedAnswer(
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

  if (
    body.confirmCorrections &&
    evalResult.wasFuzzy &&
    evalResult.matchedCanonical &&
    withinDeadline
  ) {
    return NextResponse.json({
      needsConfirmation: true,
      suggestedCanonical: evalResult.matchedCanonical,
      submittedAnswer: rawAnswer,
    });
  }

  if (withinDeadline && rawAnswer.length > 0 && evalResult.tier === "miss") {
    return NextResponse.json({
      rejected: true,
      submittedAnswer: rawAnswer,
    });
  }

  const nextRound = session.currentRound + 1;
  const isComplete = nextRound >= gamePrompts.length;
  const nextRoundExpiresAt = isComplete
    ? null
    : now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;
  const newTotalScore = session.totalScore + evalResult.score;

  await db.insert(unlimitedResults).values({
    runId: session.runId,
    promptId: currentPrompt.id,
    roundIndex: session.currentRound,
    submittedAnswer: rawAnswer,
    matchedCanonical: evalResult.matchedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    submittedAt: now,
  });

  await db
    .update(unlimitedSessions)
    .set({
      currentRound: isComplete ? gamePrompts.length : nextRound,
      status: isComplete ? "completed" : "active",
      roundStartedAt: isComplete ? null : now,
      roundExpiresAt: nextRoundExpiresAt,
      totalScore: newTotalScore,
      completedAt: isComplete ? now : null,
    })
    .where(eq(unlimitedSessions.runId, session.runId));

  return NextResponse.json({
    needsConfirmation: false,
    roundIndex: session.currentRound,
    promptId: currentPrompt.id,
    submittedAnswer: rawAnswer,
    matchedCanonical: evalResult.matchedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    totalScore: newTotalScore,
    currentRound: isComplete ? gamePrompts.length : nextRound,
    roundExpiresAt: nextRoundExpiresAt,
    completed: isComplete,
  });
}
