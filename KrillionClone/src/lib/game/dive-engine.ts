import { asc, desc, eq, and, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  dailyDives,
  diveResults,
  diveSessions,
  promptAnswers,
  prompts,
  unlimitedAnswers,
} from "@/lib/db/schema";
import { GAME_CONFIG, TIERS, TierId } from "./constants";
import { findBestAnswerMatch, normalizeAnswer } from "./normalize";
import { matchDatasetPrompt } from "@/lib/ai/dataset-matcher";
import { judgeAnswerWithGeminiDetailed } from "@/lib/ai/gemini-judge";
import { getOrSet } from "@/lib/cache/cache";
import {
  isNegativeCachedAsync,
  recordNegativeMissAsync,
} from "@/lib/cache/negative-cache";
import { getTodayDiveDateStr } from "@/lib/time";

const DEADLINE_GRACE_MS = 1500;

export async function getActiveDive(requestedDate?: string) {
  const cacheKey = `dive:active:${requestedDate ?? "today"}`;

  return getOrSet(cacheKey, 1800, async () => {
    if (requestedDate) {
      const exact = await db.query.dailyDives.findFirst({
        where: eq(dailyDives.date, requestedDate),
      });
      if (exact) return exact;
    }

    const todayStr = getTodayDiveDateStr();

    const today = await db.query.dailyDives.findFirst({
      where: eq(dailyDives.date, todayStr),
    });
    if (today) return today;

    return (
      (await db.query.dailyDives.findFirst({
        orderBy: [desc(dailyDives.date)],
      })) ?? null
    );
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

export async function syncSessionState(
  playerId: string,
  date: string,
  options?: {
    includeResults?: boolean;
    preloadedPrompts?: Awaited<ReturnType<typeof getDivePrompts>>;
  }
) {
  const includeResults = options?.includeResults ?? true;
  const [sessionRows, divePrompts] = await Promise.all([
    db
      .select()
      .from(diveSessions)
      .where(
        and(eq(diveSessions.playerId, playerId), eq(diveSessions.date, date))
      )
      .limit(1),
    options?.preloadedPrompts
      ? Promise.resolve(options.preloadedPrompts)
      : getDivePrompts(date),
  ]);

  let session = sessionRows[0] ?? null;
  if (!session) return null;

  const totalRounds = divePrompts.length;
  const now = Date.now();

  if (
    session.status === "active" &&
    session.roundExpiresAt !== null &&
    now > session.roundExpiresAt + DEADLINE_GRACE_MS
  ) {
    const expiredRound = session.currentRound;
    const prompt = divePrompts[expiredRound];
    const nextRound = expiredRound + 1;
    const isComplete = nextRound >= totalRounds;

    const [, updatedRows] = await Promise.all([
      prompt
        ? db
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
            .onConflictDoNothing()
        : Promise.resolve(),
      db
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
        .where(eq(diveSessions.runId, session.runId))
        .returning(),
    ]);

    session = updatedRows[0] ?? null;
  }

  if (!session) return null;

  if (!includeResults) {
    return { session, results: [], prompts: divePrompts };
  }

  const results = await db
    .select()
    .from(diveResults)
    .where(eq(diveResults.runId, session.runId))
    .orderBy(asc(diveResults.roundIndex));

  return { session, results, prompts: divePrompts };
}

export type AnswerBankRow = typeof promptAnswers.$inferSelect & {
  parsedAliases?: string[];
};

export interface CachedPromptBank {
  rows: AnswerBankRow[];
  exactMap: Map<string, AnswerBankRow>;
  aliasMap: Map<string, AnswerBankRow>;
}

export interface AnswerMatchResult {
  tier: TierId;
  score: number;
  matchedCanonical: string | null;
  wasFuzzy: boolean;
}

export interface MemoizedAnswerPersistInput {
  promptId: string;
  canonical: string;
  normalized: string;
  aliases: string[];
  aliasesJson: string;
  tier: Exclude<TierId, "miss">;
  score: number;
}

export interface MatchAnswerOptions {
  persistMemoizedAnswer?: (
    entry: MemoizedAnswerPersistInput
  ) => Promise<AnswerBankRow | null>;
  appendMemoizedAlias?: (entry: {
    row: AnswerBankRow;
    alias: string;
    aliasesJson: string;
  }) => Promise<void>;
}

const MISS_RESULT: AnswerMatchResult = {
  tier: "miss",
  score: 0,
  matchedCanonical: null,
  wasFuzzy: false,
};

const promptBankCache = new Map<string, CachedPromptBank>();
const unlimitedBankCache = new Map<string, CachedPromptBank>();
const inFlightBankLoadMap = new Map<string, Promise<CachedPromptBank>>();
const bankScopeEpoch: Record<"daily" | "unlimited", number> = {
  daily: 0,
  unlimited: 0,
};
const bankPromptEpoch = new Map<string, number>();
const inFlightJudgeMap = new Map<string, Promise<AnswerMatchResult>>();
const inFlightPersistMap = new Map<string, Promise<void>>();

let syntheticRowCounter = -1;

function getBankEpochToken(
  scope: "daily" | "unlimited",
  promptId: string
): string {
  const key = `${scope}:${promptId}`;
  return `${bankScopeEpoch[scope]}:${bankPromptEpoch.get(key) ?? 0}`;
}

function invalidateBankScope(
  scope: "daily" | "unlimited",
  cache: Map<string, CachedPromptBank>,
  promptId?: string
) {
  if (promptId) {
    const key = `${scope}:${promptId}`;
    cache.delete(promptId);
    inFlightBankLoadMap.delete(key);
    bankPromptEpoch.set(key, (bankPromptEpoch.get(key) ?? 0) + 1);
    return;
  }

  cache.clear();
  bankScopeEpoch[scope] += 1;
  const prefix = `${scope}:`;
  for (const key of inFlightBankLoadMap.keys()) {
    if (key.startsWith(prefix)) {
      inFlightBankLoadMap.delete(key);
    }
  }
  for (const key of bankPromptEpoch.keys()) {
    if (key.startsWith(prefix)) {
      bankPromptEpoch.delete(key);
    }
  }
}

async function withPersistLock<T>(
  key: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = inFlightPersistMap.get(key) ?? Promise.resolve();
  const current = prev.catch(() => undefined).then(fn);
  const tail = current.then(
    () => undefined,
    () => undefined
  );
  inFlightPersistMap.set(key, tail);
  try {
    return await current;
  } finally {
    if (inFlightPersistMap.get(key) === tail) {
      inFlightPersistMap.delete(key);
    }
  }
}

export function buildPromptBank(rows: AnswerBankRow[]): CachedPromptBank {
  const exactMap = new Map<string, AnswerBankRow>();
  const aliasMap = new Map<string, AnswerBankRow>();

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
    r.parsedAliases = aliases;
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
  invalidateBankScope("daily", promptBankCache, promptId);
}

export function clearUnlimitedAnswerCache(promptId?: string) {
  invalidateBankScope("unlimited", unlimitedBankCache, promptId);
}

export function seedPromptAnswerCache(promptId: string, rows: AnswerBankRow[]) {
  invalidateBankScope("daily", promptBankCache, promptId);
  promptBankCache.set(promptId, buildPromptBank([...rows]));
}

export function seedUnlimitedAnswerCache(
  promptId: string,
  rows: AnswerBankRow[]
) {
  invalidateBankScope("unlimited", unlimitedBankCache, promptId);
  unlimitedBankCache.set(promptId, buildPromptBank([...rows]));
}

export function getPromptAnswerBank(
  promptId: string
): CachedPromptBank | undefined {
  return promptBankCache.get(promptId);
}

export function getUnlimitedAnswerBank(
  promptId: string
): CachedPromptBank | undefined {
  return unlimitedBankCache.get(promptId);
}

export async function prewarmPromptAnswers(promptIds: string[]) {
  const missingEntries = promptIds
    .filter((id) => !promptBankCache.has(id))
    .map((id) => ({ id, epoch: getBankEpochToken("daily", id) }));
  if (missingEntries.length === 0) return;

  const missing = missingEntries.map((entry) => entry.id);

  try {
    const rows = await db
      .select()
      .from(promptAnswers)
      .where(inArray(promptAnswers.promptId, missing));

    const grouped = new Map<string, AnswerBankRow[]>();
    for (const r of rows) {
      let list = grouped.get(r.promptId);
      if (!list) {
        list = [];
        grouped.set(r.promptId, list);
      }
      list.push(r);
    }

    for (const { id, epoch } of missingEntries) {
      if (
        !promptBankCache.has(id) &&
        getBankEpochToken("daily", id) === epoch
      ) {
        const list = grouped.get(id) ?? [];
        promptBankCache.set(id, buildPromptBank(list));
      }
    }
  } catch (err) {
    console.warn("[DiveEngine] Failed to prewarm prompt answers:", err);
  }
}

function parseAliasesList(row: AnswerBankRow): string[] {
  if (row.parsedAliases) return row.parsedAliases;
  try {
    const parsed = JSON.parse(row.aliasesJson || "[]") as string[];
    row.parsedAliases = Array.isArray(parsed) ? parsed : [];
  } catch {
    row.parsedAliases = [];
  }
  return row.parsedAliases;
}

function mergeAliasIntoRow(
  row: AnswerBankRow,
  trimmedRaw: string,
  rawNorm: string
): boolean {
  if (!trimmedRaw || !rawNorm || rawNorm === row.normalized) {
    return false;
  }
  const aliases = parseAliasesList(row);
  if (aliases.some((a) => normalizeAnswer(a) === rawNorm)) {
    return false;
  }
  aliases.push(trimmedRaw);
  row.parsedAliases = aliases;
  row.aliasesJson = JSON.stringify(aliases);
  return true;
}

interface BankAdapter {
  scope: "daily" | "unlimited";
  cache: Map<string, CachedPromptBank>;
  loadRows: (promptId: string) => Promise<AnswerBankRow[]>;
  findExistingByNormalized: (
    promptId: string,
    normalized: string
  ) => Promise<AnswerBankRow | null>;
  insertRow: (entry: MemoizedAnswerPersistInput) => Promise<AnswerBankRow | null>;
  updateAliases: (rowId: number, aliasesJson: string) => Promise<void>;
}

const dailyBankAdapter: BankAdapter = {
  scope: "daily",
  cache: promptBankCache,
  async loadRows(promptId) {
    return db
      .select()
      .from(promptAnswers)
      .where(eq(promptAnswers.promptId, promptId));
  },
  async findExistingByNormalized(promptId, normalized) {
    const rows = await db
      .select()
      .from(promptAnswers)
      .where(
        and(
          eq(promptAnswers.promptId, promptId),
          eq(promptAnswers.normalized, normalized)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },
  async insertRow(entry) {
    const inserted = await db
      .insert(promptAnswers)
      .values({
        promptId: entry.promptId,
        canonical: entry.canonical,
        normalized: entry.normalized,
        aliasesJson: entry.aliasesJson,
        tier: entry.tier,
        score: entry.score,
      })
      .returning();
    return inserted[0] ?? null;
  },
  async updateAliases(rowId, aliasesJson) {
    await db
      .update(promptAnswers)
      .set({ aliasesJson })
      .where(eq(promptAnswers.id, rowId));
  },
};

const unlimitedBankAdapter: BankAdapter = {
  scope: "unlimited",
  cache: unlimitedBankCache,
  async loadRows(promptId) {
    return db
      .select()
      .from(unlimitedAnswers)
      .where(eq(unlimitedAnswers.promptId, promptId));
  },
  async findExistingByNormalized(promptId, normalized) {
    const rows = await db
      .select()
      .from(unlimitedAnswers)
      .where(
        and(
          eq(unlimitedAnswers.promptId, promptId),
          eq(unlimitedAnswers.normalized, normalized)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },
  async insertRow(entry) {
    const inserted = await db
      .insert(unlimitedAnswers)
      .values({
        promptId: entry.promptId,
        canonical: entry.canonical,
        normalized: entry.normalized,
        aliasesJson: entry.aliasesJson,
        tier: entry.tier,
        score: entry.score,
      })
      .returning();
    return inserted[0] ?? null;
  },
  async updateAliases(rowId, aliasesJson) {
    await db
      .update(unlimitedAnswers)
      .set({ aliasesJson })
      .where(eq(unlimitedAnswers.id, rowId));
  },
};

async function getOrLoadBank(
  adapter: BankAdapter,
  promptId: string
): Promise<CachedPromptBank> {
  const cached = adapter.cache.get(promptId);
  if (cached) {
    return cached;
  }

  const loadKey = `${adapter.scope}:${promptId}`;
  const existingLoad = inFlightBankLoadMap.get(loadKey);
  if (existingLoad) {
    return existingLoad;
  }

  const startEpoch = getBankEpochToken(adapter.scope, promptId);
  const loadPromise = (async (): Promise<CachedPromptBank> => {
    const preloaded = adapter.cache.get(promptId);
    if (preloaded) {
      return preloaded;
    }

    let rows: AnswerBankRow[] = [];
    try {
      rows = await adapter.loadRows(promptId);
    } catch (err) {
      console.warn(
        `[DiveEngine] Failed to load ${adapter.scope} answer bank for ${promptId}:`,
        err
      );
      rows = [];
    }

    // Re-check cache after await in case seed/prewarm populated it while loading
    const populatedDuringLoad = adapter.cache.get(promptId);
    if (populatedDuringLoad) {
      return populatedDuringLoad;
    }

    const built = buildPromptBank(rows);
    if (getBankEpochToken(adapter.scope, promptId) === startEpoch) {
      adapter.cache.set(promptId, built);
    }
    return built;
  })().finally(() => {
    if (inFlightBankLoadMap.get(loadKey) === loadPromise) {
      inFlightBankLoadMap.delete(loadKey);
    }
  });

  inFlightBankLoadMap.set(loadKey, loadPromise);
  return loadPromise;
}

async function matchAnswerWithBank(
  adapter: BankAdapter,
  promptId: string,
  rawAnswer: string,
  promptText?: string,
  templateKey?: string | null,
  paramsJson?: string | null,
  options?: MatchAnswerOptions
): Promise<AnswerMatchResult> {
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) {
    return MISS_RESULT;
  }

  // 0. Zero-copy Dataset Engine lookup (IMDb, Geo, Wikidata) (< 0.05ms)
  if (templateKey) {
    const dsMatch = await matchDatasetPrompt(templateKey, paramsJson, rawAnswer);
    if (dsMatch) {
      return dsMatch;
    }
  }

  // 1. In-memory Answer Bank with O(1) exact and alias lookups (Instant < 0.01ms)
  const bank = await getOrLoadBank(adapter, promptId);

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

  // 2. Negative Miss Cache & Real-Time Fallback Judge (with Living Answer Bank memoization)
  const trimmedPromptText = promptText?.trim() ?? "";
  if (!trimmedPromptText) {
    return MISS_RESULT;
  }

  if (await isNegativeCachedAsync(promptId, norm)) {
    return MISS_RESULT;
  }

  const inFlightKey = `${adapter.scope}:${promptId}:${norm}`;
  const existingInFlight = inFlightJudgeMap.get(inFlightKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const resolvedBank = bank;
  const trimmedRaw = rawAnswer.trim();

  const judgePromise = (async (): Promise<AnswerMatchResult> => {
    const judged = await judgeAnswerWithGeminiDetailed(
      trimmedPromptText,
      rawAnswer
    );

    if (judged.status === "error") {
      // Transient failure/timeout/missing-key: fail closed WITHOUT poisoning negative cache
      return MISS_RESULT;
    }

    if (judged.status === "invalid") {
      void recordNegativeMissAsync(promptId, norm);
      return MISS_RESULT;
    }

    const canonical = judged.canonical.trim();
    const canonicalNorm = normalizeAnswer(canonical);
    if (!canonicalNorm) {
      return MISS_RESULT;
    }

    const persistKey = `${adapter.scope}:${promptId}:${canonicalNorm}`;
    return withPersistLock(persistKey, async () => {
      // Check in-memory exactMap first (may have been populated by a concurrent request)
      const existingInMemory = resolvedBank.exactMap.get(canonicalNorm);
      if (existingInMemory) {
        if (
          norm !== canonicalNorm &&
          !resolvedBank.exactMap.has(norm) &&
          !resolvedBank.aliasMap.has(norm)
        ) {
          const changed = mergeAliasIntoRow(existingInMemory, trimmedRaw, norm);
          resolvedBank.aliasMap.set(norm, existingInMemory);
          if (changed) {
            try {
              if (options?.appendMemoizedAlias) {
                await options.appendMemoizedAlias({
                  row: existingInMemory,
                  alias: trimmedRaw,
                  aliasesJson: existingInMemory.aliasesJson,
                });
              } else if (existingInMemory.id > 0) {
                await adapter.updateAliases(
                  existingInMemory.id,
                  existingInMemory.aliasesJson
                );
              }
            } catch (err) {
              console.warn(
                `[DiveEngine] Failed to persist alias for ${promptId}:`,
                err
              );
            }
          }
        }
        return {
          tier: existingInMemory.tier as TierId,
          score: existingInMemory.score,
          matchedCanonical: existingInMemory.canonical,
          wasFuzzy: false,
        };
      }

      const score = TIERS[judged.tier].score;
      const aliases = norm !== canonicalNorm && trimmedRaw ? [trimmedRaw] : [];
      const aliasesJson = JSON.stringify(aliases);

      let row: AnswerBankRow | null = null;
      if (options?.persistMemoizedAnswer) {
        try {
          row = await options.persistMemoizedAnswer({
            promptId,
            canonical,
            normalized: canonicalNorm,
            aliases,
            aliasesJson,
            tier: judged.tier,
            score,
          });
        } catch (err) {
          console.warn(
            `[DiveEngine] Custom memoized answer persist failed for ${promptId}:`,
            err
          );
        }
      } else {
        try {
          // Deduplicate against DB since (prompt_id, normalized) index is non-unique
          const existingInDb = await adapter.findExistingByNormalized(
            promptId,
            canonicalNorm
          );
          if (existingInDb) {
            row = existingInDb;
            const changed = mergeAliasIntoRow(row, trimmedRaw, norm);
            if (changed && row.id > 0) {
              try {
                await adapter.updateAliases(row.id, row.aliasesJson);
              } catch (err) {
                console.warn(
                  `[DiveEngine] Failed to update aliases on existing DB row for ${promptId}:`,
                  err
                );
              }
            }
          } else {
            row = await adapter.insertRow({
              promptId,
              canonical,
              normalized: canonicalNorm,
              aliases,
              aliasesJson,
              tier: judged.tier,
              score,
            });
          }
        } catch (err) {
          console.warn(
            `[DiveEngine] Failed to persist memoized ${adapter.scope} answer for ${promptId}:`,
            err
          );
        }
      }

      if (!row) {
        row = {
          id: syntheticRowCounter--,
          promptId,
          canonical,
          normalized: canonicalNorm,
          aliasesJson,
          tier: judged.tier,
          score,
          parsedAliases: aliases,
        };
      }

      const rowAliases = parseAliasesList(row);

      if (!resolvedBank.rows.includes(row)) {
        resolvedBank.rows.push(row);
      }
      if (!resolvedBank.exactMap.has(canonicalNorm)) {
        resolvedBank.exactMap.set(canonicalNorm, row);
      }
      for (const a of rowAliases) {
        const an = normalizeAnswer(a);
        if (
          an &&
          !resolvedBank.exactMap.has(an) &&
          !resolvedBank.aliasMap.has(an)
        ) {
          resolvedBank.aliasMap.set(an, row);
        }
      }
      if (
        norm !== canonicalNorm &&
        !resolvedBank.exactMap.has(norm) &&
        !resolvedBank.aliasMap.has(norm)
      ) {
        resolvedBank.aliasMap.set(norm, row);
      }

      return {
        tier: row.tier as TierId,
        score: row.score,
        matchedCanonical: row.canonical,
        wasFuzzy: false,
      };
    });
  })().finally(() => {
    inFlightJudgeMap.delete(inFlightKey);
  });

  inFlightJudgeMap.set(inFlightKey, judgePromise);
  return judgePromise;
}

export async function matchPromptAnswer(
  promptId: string,
  rawAnswer: string,
  promptText?: string,
  templateKey?: string | null,
  paramsJson?: string | null,
  options?: MatchAnswerOptions
): Promise<AnswerMatchResult> {
  return matchAnswerWithBank(
    dailyBankAdapter,
    promptId,
    rawAnswer,
    promptText,
    templateKey,
    paramsJson,
    options
  );
}

export async function matchUnlimitedAnswer(
  promptId: string,
  rawAnswer: string,
  promptText?: string,
  templateKey?: string | null,
  paramsJson?: string | null,
  options?: MatchAnswerOptions
): Promise<AnswerMatchResult> {
  return matchAnswerWithBank(
    unlimitedBankAdapter,
    promptId,
    rawAnswer,
    promptText,
    templateKey,
    paramsJson,
    options
  );
}
