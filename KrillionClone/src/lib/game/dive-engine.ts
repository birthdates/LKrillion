import { asc, desc, eq, and, inArray } from "drizzle-orm";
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

export interface CachedPromptBank {
  rows: (typeof promptAnswers.$inferSelect)[];
  exactMap: Map<string, typeof promptAnswers.$inferSelect>;
  aliasMap: Map<string, typeof promptAnswers.$inferSelect>;
}

const promptBankCache = new Map<string, CachedPromptBank>();

export function buildPromptBank(
  rows: (typeof promptAnswers.$inferSelect)[]
): CachedPromptBank {
  const exactMap = new Map<string, typeof promptAnswers.$inferSelect>();
  const aliasMap = new Map<string, typeof promptAnswers.$inferSelect>();

  for (const r of rows) {
    const norm = r.normalized;
    if (norm && !exactMap.has(norm)) {
      exactMap.set(norm, r);
    }
    let aliases: string[] = [];
    try {
      aliases = JSON.parse(r.aliasesJson || "[]") as string[];
    } catch {
      aliases = [];
    }
    (r as typeof r & { parsedAliases?: string[] }).parsedAliases = aliases;
    for (const a of aliases) {
      const an = normalizeAnswer(a);
      if (an && !aliasMap.has(an) && !exactMap.has(an)) {
        aliasMap.set(an, r);
      }
    }
  }

  return { rows, exactMap, aliasMap };
}

export function clearPromptAnswerCache(promptId?: string) {
  if (promptId) {
    promptBankCache.delete(promptId);
  } else {
    promptBankCache.clear();
  }
}

export async function prewarmPromptAnswers(promptIds: string[]) {
  const missing = promptIds.filter((id) => !promptBankCache.has(id));
  if (missing.length === 0) return;

  try {
    const rows = await db
      .select()
      .from(promptAnswers)
      .where(inArray(promptAnswers.promptId, missing));

    const grouped = new Map<string, (typeof promptAnswers.$inferSelect)[]>();
    for (const r of rows) {
      let list = grouped.get(r.promptId);
      if (!list) {
        list = [];
        grouped.set(r.promptId, list);
      }
      list.push(r);
    }

    for (const id of missing) {
      const list = grouped.get(id) ?? [];
      promptBankCache.set(id, buildPromptBank(list));
    }
  } catch (err) {
    console.warn("[DiveEngine] Failed to prewarm prompt answers:", err);
  }
}

export async function matchPromptAnswer(
  promptId: string,
  rawAnswer: string,
  _promptText?: string,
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

  // 0. Zero-copy Dataset Engine lookup (IMDb, Geo, Wikidata) (< 0.05ms)
  if (templateKey) {
    const dsMatch = await matchDatasetPrompt(templateKey, paramsJson, rawAnswer);
    if (dsMatch) {
      return dsMatch;
    }
  }

  // 1. In-memory Answer Bank with O(1) exact and alias lookups (Instant < 0.01ms)
  let bank = promptBankCache.get(promptId);
  if (!bank) {
    const rows = await db
      .select()
      .from(promptAnswers)
      .where(eq(promptAnswers.promptId, promptId));
    bank = buildPromptBank(rows);
    promptBankCache.set(promptId, bank);
  }

  // Fast O(1) exact match
  const exactMatch = bank.exactMap.get(norm);
  if (exactMatch) {
    return {
      tier: exactMatch.tier as TierId,
      score: exactMatch.score,
      matchedCanonical: exactMatch.canonical,
      wasFuzzy: false,
    };
  }

  // Fast O(1) alias match
  const aliasMatch = bank.aliasMap.get(norm);
  if (aliasMatch) {
    return {
      tier: aliasMatch.tier as TierId,
      score: aliasMatch.score,
      matchedCanonical: aliasMatch.canonical,
      wasFuzzy: false,
    };
  }

  // Fast fuzzy, segment, Roman numeral, and acronym match (< 0.15ms)
  const localMatch = findBestAnswerMatch(rawAnswer, bank.rows);
  if (localMatch) {
    return {
      tier: localMatch.row.tier as TierId,
      score: localMatch.row.score,
      matchedCanonical: localMatch.row.canonical,
      wasFuzzy: localMatch.wasFuzzy,
    };
  }

  // Instant miss without blocking on synchronous Gemini network calls!
  return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
}
