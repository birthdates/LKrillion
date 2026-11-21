import { asc, desc, eq, and } from "drizzle-orm";
import { db } from "./db";
import {
  dailyDives,
  diveResults,
  diveSessions,
  promptAnswers,
  prompts,
} from "./db/schema";
import { GAME_CONFIG, TIERS, TierId } from "./constants";
import { findBestAnswerMatch, normalizeAnswer } from "./normalize";
import { matchDatasetPrompt } from "./dataset-matcher";
import { judgeAnswerWithGemini } from "./gemini-judge";

const DEADLINE_GRACE_MS = 1500;

export async function getActiveDive(requestedDate?: string) {
  if (requestedDate) {
    const exact = await db
      .select()
      .from(dailyDives)
      .where(eq(dailyDives.date, requestedDate))
      .get();
    if (exact) return exact;
  }

  const now = new Date();
  const shifted = new Date(
    now.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * 60 * 60 * 1000
  );
  const todayStr = shifted.toISOString().slice(0, 10);

  const today = await db
    .select()
    .from(dailyDives)
    .where(eq(dailyDives.date, todayStr))
    .get();
  if (today) return today;

  return db
    .select()
    .from(dailyDives)
    .orderBy(desc(dailyDives.date))
    .limit(1)
    .get();
}

export async function getDivePrompts(date: string) {
  return db
    .select({
      id: prompts.id,
      roundIndex: prompts.roundIndex,
      text: prompts.text,
      templateKey: prompts.templateKey,
      paramsJson: prompts.paramsJson,
    })
    .from(prompts)
    .where(eq(prompts.date, date))
    .orderBy(asc(prompts.roundIndex))
    .all();
}

export async function syncSessionState(playerId: string, date: string) {
  let session = await db
    .select()
    .from(diveSessions)
    .where(
      and(eq(diveSessions.playerId, playerId), eq(diveSessions.date, date))
    )
    .get();

  if (!session) return null;

  const divePrompts = await getDivePrompts(date);
  const totalRounds = divePrompts.length;
  const now = Date.now();

  if (
    session.status === "active" &&
    session.roundExpiresAt !== null &&
    now > session.roundExpiresAt + DEADLINE_GRACE_MS
  ) {
    const expiredRound = session.currentRound;
    const prompt = divePrompts[expiredRound];

    if (prompt) {
      await db
        .insert(diveResults)
        .values({
          runId: session.runId,
          promptId: prompt.id,
          roundIndex: expiredRound,
          submittedAnswer: "",
          matchedCanonical: null,
          tier: "miss",
          score: 0,
          submittedAt: session.roundExpiresAt,
        })
        .onConflictDoNothing();
    }

    const nextRound = expiredRound + 1;
    const isComplete = nextRound >= totalRounds;

    await db
      .update(diveSessions)
      .set({
        currentRound: isComplete ? totalRounds : nextRound,
        status: isComplete ? "completed" : "active",
        roundStartedAt: isComplete ? null : now,
        roundExpiresAt: isComplete
          ? null
          : now + GAME_CONFIG.PROMPT_DURATION_MS,
        completedAt: isComplete ? now : null,
      })
      .where(eq(diveSessions.runId, session.runId));

    session = await db
      .select()
      .from(diveSessions)
      .where(eq(diveSessions.runId, session.runId))
      .get();
  }

  if (!session) return null;

  const results = await db
    .select()
    .from(diveResults)
    .where(eq(diveResults.runId, session.runId))
    .orderBy(asc(diveResults.roundIndex))
    .all();

  return { session, results };
}

export async function matchPromptAnswer(
  promptId: string,
  rawAnswer: string,
  promptText?: string,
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

  // 0. Zero-copy Dataset Engine lookup (IMDb, Geo, Wikidata)
  if (templateKey) {
    const dsMatch = await matchDatasetPrompt(templateKey, paramsJson, rawAnswer);
    if (dsMatch) {
      return dsMatch;
    }
  }

  // 1. Pre-seeded SQLite answer bank
  const candidates = await db
    .select()
    .from(promptAnswers)
    .where(eq(promptAnswers.promptId, promptId))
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

  // 2. Live Gemini fallback judge + SQLite cache
  if (promptText) {
    const judged = await judgeAnswerWithGemini(promptText, rawAnswer);
    if (judged) {
      const score = TIERS[judged.tier].score;
      const canonNorm = normalizeAnswer(judged.canonical);
      const aliases = canonNorm !== norm ? [rawAnswer.trim()] : [];

      await db.insert(promptAnswers).values({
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
  }

  return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
}
