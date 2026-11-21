import { asc, desc, eq, and } from "drizzle-orm";
import { db } from "../db";
import {
  dailyDives,
  diveResults,
  diveSessions,
  promptAnswers,
  prompts,
} from "../db/schema";
import { GAME_CONFIG, TIERS, TierId } from "./constants";
import { findBestAnswerMatch, normalizeAnswer } from "./normalize";
import { matchDatasetPrompt } from "../ai/dataset-matcher";
import { judgeAnswerWithGemini } from "../ai/gemini-judge";
import { getOrSet } from "../cache/cache";

const DEADLINE_GRACE_MS = 1500;

export async function getActiveDive(requestedDate?: string) {
  const cacheKey = `dive:active:${requestedDate ?? "today"}`;

  return getOrSet(cacheKey, 1800, async () => {
    if (requestedDate) {
      const exact = await db
        .select()
        .from(dailyDives)
        .where(eq(dailyDives.date, requestedDate))
        .limit(1);
      if (exact[0]) return exact[0];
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
      .limit(1);
    if (today[0]) return today[0];

    const latest = await db
      .select()
      .from(dailyDives)
      .orderBy(desc(dailyDives.date))
      .limit(1);
    return latest[0] ?? null;
  });
}

export async function getDivePrompts(date: string) {
  const cacheKey = `dive:prompts:${date}`;

  return getOrSet(cacheKey, 86400, async () => {
    return db
      .select({
        id: prompts.id,
        roundIndex: prompts.roundIndex,
        text: prompts.text,
        category: prompts.category,
        templateKey: prompts.templateKey,
        paramsJson: prompts.paramsJson,
      })
      .from(prompts)
      .where(eq(prompts.date, date))
      .orderBy(asc(prompts.roundIndex));
  });
}

export async function syncSessionState(playerId: string, date: string) {
  const sessionRows = await db
    .select()
    .from(diveSessions)
    .where(
      and(eq(diveSessions.playerId, playerId), eq(diveSessions.date, date))
    )
    .limit(1);

  let session = sessionRows[0] ?? null;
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

    const refreshed = await db
      .select()
      .from(diveSessions)
      .where(eq(diveSessions.runId, session.runId))
      .limit(1);
    session = refreshed[0] ?? null;
  }

  if (!session) return null;

  const results = await db
    .select()
    .from(diveResults)
    .where(eq(diveResults.runId, session.runId))
    .orderBy(asc(diveResults.roundIndex));

  return { session, results };
}

const promptAnswerCache = new Map<string, (typeof promptAnswers.$inferSelect)[]>();

export function clearPromptAnswerCache(promptId?: string) {
  if (promptId) {
    promptAnswerCache.delete(promptId);
  } else {
    promptAnswerCache.clear();
  }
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

  // 1. In-memory / Pre-seeded PostgreSQL answer bank (Instant < 0.1ms)
  let candidates = promptAnswerCache.get(promptId);
  if (!candidates) {
    candidates = await db
      .select()
      .from(promptAnswers)
      .where(eq(promptAnswers.promptId, promptId));
    promptAnswerCache.set(promptId, candidates);
  }

  const localMatch = findBestAnswerMatch(rawAnswer, candidates);
  if (localMatch) {
    return {
      tier: localMatch.row.tier as TierId,
      score: localMatch.row.score,
      matchedCanonical: localMatch.row.canonical,
      wasFuzzy: localMatch.wasFuzzy,
    };
  }

  // 2. Fast live Gemini fallback judge with strict 800ms cap (for deep unlisted gems)
  if (promptText && norm.length >= 3) {
    const judged = await judgeAnswerWithGemini(promptText, rawAnswer);
    if (judged) {
      const score = TIERS[judged.tier].score;
      const canonNorm = normalizeAnswer(judged.canonical);
      const aliases = canonNorm !== norm ? [rawAnswer.trim()] : [];

      const inserted = await db.insert(promptAnswers).values({
        promptId,
        canonical: judged.canonical,
        normalized: canonNorm || norm,
        aliasesJson: JSON.stringify(aliases),
        tier: judged.tier,
        score,
      }).returning();

      if (inserted[0]) {
        candidates.push(inserted[0]);
      }

      return {
        tier: judged.tier,
        score,
        matchedCanonical: judged.canonical,
        wasFuzzy: canonNorm !== norm && canonNorm.length >= 3,
      };
    }
  }

  return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
}
