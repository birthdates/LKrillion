import crypto from "node:crypto";
import { count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  dailyDives,
  promptAnswers,
  prompts,
  refMovies,
  refPlaces,
  refWikidata,
  unlimitedAnswers,
  unlimitedGames,
  unlimitedPrompts,
} from "@/lib/db/schema";
import { TIERS, TierId } from "@/lib/game/constants";
import { normalizeAnswer } from "@/lib/game/normalize";
import { normalizeWikidataCategory } from "./dataset-matcher";
import {
  getPromptGenerationRules,
  validatePromptAnswers,
  TierAnswer,
} from "./tier-validator";

export const MAX_UNLIMITED_POOL = 50_000;

interface GeneratedAnswer {
  canonical: string;
  aliases?: string[];
  tier: Exclude<TierId, "miss">;
}

interface GeneratedPrompt {
  roundIndex: number;
  category?: string;
  text: string;
  templateKey?: string | null;
  params?: Record<string, unknown> | null;
  answers?: GeneratedAnswer[];
}

interface GeneratedDive {
  date: string;
  dayNumber: number;
  prompts: GeneratedPrompt[];
}

interface GeneratedUnlimitedGame {
  prompts: GeneratedPrompt[];
}

const ALLOWED_DATASET_TEMPLATES = new Set([
  "imdb_movie",
  "geo_place",
  "wikidata_category",
]);

export interface DatasetAvailabilityStats {
  moviesTotal: number;
  placesTotal: number;
  wikidataCategories: { category: string; total: number }[];
}

export function formatAvailableDatasetInstructions(
  stats: DatasetAvailabilityStats
): string {
  const templates: string[] = [];
  if (stats.moviesTotal > 0) {
    templates.push(
      `- "imdb_movie": params { "titleType": "movie"|"tvSeries", "minYear"?: number, "maxYear"?: number, "minVotes"?: number, "genre"?: "Action"|"Comedy"|"Drama"|"Horror"|"Sci-Fi"|"Animation", "containsLetter"?: string, "startsWith"?: string }`
    );
  }
  if (stats.placesTotal > 0) {
    templates.push(
      `- "geo_place": params { "kind": "country"|"capital", "region"?: "Europe"|"Asia"|"Africa"|"Americas"|"Oceania", "containsLetter"?: string, "startsWith"?: string }`
    );
  }

  const populatedWikidata = stats.wikidataCategories
    .filter((c) => c.total > 0 && c.category.trim().length > 0)
    .sort((a, b) => a.category.localeCompare(b.category));

  if (populatedWikidata.length > 0) {
    const categoryUnion = populatedWikidata
      .map((c) => `"${c.category}"`)
      .join("|");
    const countsNote = populatedWikidata
      .map((c) => `${c.category}=${c.total}`)
      .join(", ");
    templates.push(
      `- "wikidata_category": params { "category": ${categoryUnion}, "containsLetter"?: string, "startsWith"?: string } (populated: ${countsNote})`
    );
  }

  if (templates.length === 0) {
    return "No local reference datasets are synced yet; generate pre-scored 'answers' arrays for all 7 prompts.";
  }

  return `You have these live local dataset templates available (for dataset prompts, set "templateKey" + "params" and leave "answers": []):
${templates.join("\n")}
Mix 3-4 dataset-template prompts (whose text matches the exact filter) and 3-4 creative prompts (with 65-85 pre-scored "answers") per 7-prompt game.`;
}

export async function getAvailableDatasetInstructions(): Promise<string> {
  const [moviesRows, placesRows, wikidataRows] = await Promise.all([
    db.select({ total: count() }).from(refMovies),
    db.select({ total: count() }).from(refPlaces),
    db
      .select({
        category: refWikidata.category,
        total: count(),
      })
      .from(refWikidata)
      .groupBy(refWikidata.category),
  ]);

  return formatAvailableDatasetInstructions({
    moviesTotal: moviesRows[0]?.total ?? 0,
    placesTotal: placesRows[0]?.total ?? 0,
    wikidataCategories: wikidataRows.map((r) => ({
      category: r.category,
      total: Number(r.total ?? 0),
    })),
  });
}

async function getPopulatedWikidataCategories(): Promise<Set<string>> {
  const rows = await db
    .select({
      category: refWikidata.category,
      total: count(),
    })
    .from(refWikidata)
    .groupBy(refWikidata.category);

  const set = new Set<string>();
  for (const row of rows) {
    if (Number(row.total ?? 0) > 0 && row.category) {
      set.add(normalizeWikidataCategory(row.category));
    }
  }
  return set;
}

export function stripMarkdownJsonFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

async function callGeminiJson<T>(promptText: string): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const models = [
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ];

  let lastErr: unknown;
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.85,
            maxOutputTokens: 16384,
          },
        }),
      });

      if (!res.ok) {
        throw new Error(`Gemini status ${res.status}: ${await res.text()}`);
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();

      if (!text) throw new Error("Empty candidate response");
      return JSON.parse(stripMarkdownJsonFences(text)) as T;
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(`All Gemini models failed: ${String(lastErr)}`);
}

function isValidDatasetPrompt(
  candidate: GeneratedPrompt,
  allowedWikidataCategories?: Set<string>
): boolean {
  if (!candidate.templateKey || !ALLOWED_DATASET_TEMPLATES.has(candidate.templateKey)) {
    return false;
  }
  if (candidate.templateKey === "wikidata_category") {
    const rawCat = candidate.params?.category;
    if (typeof rawCat !== "string") return false;
    const normCat = normalizeWikidataCategory(rawCat);
    if (!normCat) return false;
    if (allowedWikidataCategories !== undefined && !allowedWikidataCategories.has(normCat)) {
      return false;
    }
  }
  return true;
}

export async function generateOrRerollPrompt(
  candidate: GeneratedPrompt,
  category: string,
  roundIndex: number,
  maxRetries = 5,
  allowedWikidataCategories?: Set<string>
): Promise<GeneratedPrompt> {
  let current: GeneratedPrompt = {
    ...candidate,
    roundIndex: candidate.roundIndex ?? roundIndex,
  };

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    // Only skip answer-array validation when templateKey + params are genuinely valid
    if (current.templateKey) {
      if (isValidDatasetPrompt(current, allowedWikidataCategories)) {
        return current;
      }
      current = {
        ...current,
        templateKey: null,
        params: null,
      };
    }

    const validation = validatePromptAnswers({
      ...current,
      answers: current.answers as TierAnswer[] | undefined,
    });

    if (validation.valid) {
      return current;
    }

    console.warn(
      `[TierValidator] Round ${roundIndex} ("${current.text || "unnamed"}") failed validation (attempt ${attempt}/${maxRetries}): ${validation.reasons.join("; ")}. Re-rolling slot in category "${category}"...`
    );

    try {
      const retryPrompt = `You are generating a single expansive replacement round with 65–85 valid answers (Round ${roundIndex + 1}) for LKrillion in category "${category}".
The previous candidate failed validation: ${validation.reasons.join("; ")}.

${getPromptGenerationRules()}

Return ONLY valid JSON matching this shape:
{
  "prompt": {
    "roundIndex": ${roundIndex},
    "category": "${category}",
    "text": "Name a...",
    "templateKey": null,
    "params": null,
    "answers": [
      { "canonical": "Answer", "aliases": [], "tier": "krillion" }
    ]
  }
}`;
      const res = await callGeminiJson<{ prompt: GeneratedPrompt }>(retryPrompt);
      if (res?.prompt) {
        current = {
          ...res.prompt,
          roundIndex: res.prompt.roundIndex ?? roundIndex,
        };
      }
    } catch (err) {
      console.error(`[TierValidator] Slot re-roll call failed on attempt ${attempt}:`, err);
    }
  }

  return current;
}

export async function generateDailyBatch(daysAhead = 7): Promise<number> {
  const [latestRows, allowedWikidataCategories, datasetGuide] = await Promise.all([
    db.select().from(dailyDives).orderBy(desc(dailyDives.date)).limit(1),
    getPopulatedWikidataCategories(),
    getAvailableDatasetInstructions(),
  ]);

  const latest = latestRows[0];
  let startDate = new Date();
  let startDayNumber = 1;

  if (latest) {
    startDate = new Date(`${latest.date}T00:00:00Z`);
    startDate.setUTCDate(startDate.getUTCDate() + 1);
    startDayNumber = latest.dayNumber + 1;
  }

  const promptText = `Generate ${daysAhead} daily trivia dives starting at date "${startDate
    .toISOString()
    .slice(0, 10)}" (Day #${startDayNumber}).
Each dive must have exactly 7 prompts with categories (Geography, Pop Culture, Movies, Science, Literature, Sports, History, Music, Food).

${datasetGuide}

Return ONLY valid JSON matching:
{
  "dives": [
    {
      "date": "YYYY-MM-DD",
      "dayNumber": number,
      "prompts": [
        {
          "roundIndex": 0,
          "category": "Geography",
          "text": "Name a country with the letter P in its name",
          "templateKey": null,
          "params": null,
          "answers": [
            { "canonical": "Portugal", "aliases": [], "tier": "plankton" },
            { "canonical": "Papua New Guinea", "aliases": ["PNG"], "tier": "deepcut" }
          ]
        }
      ]
    }
  ]
}

${getPromptGenerationRules()}`;

  const parsed = await callGeminiJson<{ dives: GeneratedDive[] }>(promptText);
  if (!parsed.dives || !Array.isArray(parsed.dives)) {
    throw new Error("Invalid Gemini dives payload format");
  }

  const now = Date.now();
  for (const dive of parsed.dives) {
    const resetDate = new Date(`${dive.date}T05:00:00.000Z`);
    resetDate.setUTCDate(resetDate.getUTCDate() + 1);

    await db
      .insert(dailyDives)
      .values({
        date: dive.date,
        dayNumber: dive.dayNumber,
        resetsAt: resetDate.toISOString(),
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: dailyDives.date,
        set: {
          dayNumber: dive.dayNumber,
          resetsAt: resetDate.toISOString(),
        },
      });

    const finalPrompts: GeneratedPrompt[] = [];
    for (let i = 0; i < dive.prompts.length; i++) {
      const p = dive.prompts[i];
      const cat =
        p.category ??
        [
          "Geography",
          "Pop Culture",
          "Movies",
          "Science",
          "Literature",
          "Sports",
          "Music",
        ][i % 7];
      const resolvedRoundIndex = p.roundIndex ?? i;
      const validated = await generateOrRerollPrompt(
        p,
        cat,
        resolvedRoundIndex,
        5,
        allowedWikidataCategories
      );
      finalPrompts.push({
        ...validated,
        roundIndex: validated.roundIndex ?? resolvedRoundIndex,
      });
    }

    for (let i = 0; i < finalPrompts.length; i++) {
      const p = finalPrompts[i];
      const roundIdx = p.roundIndex ?? i;
      const promptId = `${dive.date}:p${roundIdx + 1}`;
      await db
        .insert(prompts)
        .values({
          id: promptId,
          date: dive.date,
          roundIndex: roundIdx,
          text: p.text,
          category: p.category ?? null,
          templateKey: p.templateKey ?? null,
          paramsJson: p.params ? JSON.stringify(p.params) : null,
        })
        .onConflictDoUpdate({
          target: prompts.id,
          set: {
            text: p.text,
            category: p.category ?? null,
            templateKey: p.templateKey ?? null,
            paramsJson: p.params ? JSON.stringify(p.params) : null,
          },
        });

      await db
        .delete(promptAnswers)
        .where(eq(promptAnswers.promptId, promptId));

      const answers = (p.answers ?? []).filter((a) =>
        Boolean(a.canonical && a.tier && TIERS[a.tier])
      );
      if (answers.length > 0) {
        await db.insert(promptAnswers).values(
          answers.map((a) => ({
            promptId,
            canonical: a.canonical,
            normalized: normalizeAnswer(a.canonical),
            aliasesJson: JSON.stringify(a.aliases ?? []),
            tier: a.tier,
            score: TIERS[a.tier].score,
          }))
        );
      }
    }
  }

  return parsed.dives.length;
}

export async function generateUnlimitedBatch(batchSize = 10): Promise<number> {
  const poolRows = await db
    .select({ total: count() })
    .from(unlimitedGames);
  const currentPool = poolRows[0]?.total ?? 0;

  if (currentPool >= MAX_UNLIMITED_POOL) {
    return 0;
  }

  const toCreate = Math.min(batchSize, MAX_UNLIMITED_POOL - currentPool);
  const [datasetGuide, allowedWikidataCategories] = await Promise.all([
    getAvailableDatasetInstructions(),
    getPopulatedWikidataCategories(),
  ]);

  const promptText = `Generate ${toCreate} distinct random 7-prompt trivia games for LKrillion Unlimited mode.

${datasetGuide}

Return ONLY valid JSON:
{
  "games": [
    {
      "prompts": [
        {
          "roundIndex": 0,
          "category": "Geography",
          "text": "Name a...",
          "templateKey": null,
          "params": null,
          "answers": [
            { "canonical": "Answer", "aliases": ["alt"], "tier": "plankton" }
          ]
        }
      ]
    }
  ]
}

Rules:
- Exactly 7 prompts per game.
- Varied categories across trivia domains.
- Mix dataset templates (templateKey + params, answers: []) with creative prompts (templateKey: null).

${getPromptGenerationRules()}`;

  const parsed = await callGeminiJson<{ games: GeneratedUnlimitedGame[] }>(
    promptText
  );
  if (!parsed.games || !Array.isArray(parsed.games)) {
    throw new Error("Invalid Gemini Unlimited payload format");
  }

  const now = Date.now();
  let createdCount = 0;

  for (const game of parsed.games) {
    if (!game.prompts || game.prompts.length < 7) continue;

    const validatedPrompts: GeneratedPrompt[] = [];
    for (let i = 0; i < 7; i++) {
      const p = game.prompts[i];
      const category = p.category ?? "General Trivia";
      const resolvedRoundIndex = p.roundIndex ?? i;
      const validP = await generateOrRerollPrompt(
        p,
        category,
        resolvedRoundIndex,
        5,
        allowedWikidataCategories
      );
      validatedPrompts.push({
        ...validP,
        roundIndex: validP.roundIndex ?? resolvedRoundIndex,
      });
    }

    const gameId = crypto.randomUUID();
    await db.insert(unlimitedGames).values({
      id: gameId,
      createdAt: now,
    });

    for (let i = 0; i < validatedPrompts.length; i++) {
      const p = validatedPrompts[i];
      const roundIdx = p.roundIndex ?? i;
      const promptId = `${gameId}:p${roundIdx + 1}`;
      await db.insert(unlimitedPrompts).values({
        id: promptId,
        gameId,
        roundIndex: roundIdx,
        text: p.text,
        category: p.category ?? null,
        templateKey: p.templateKey ?? null,
        paramsJson: p.params ? JSON.stringify(p.params) : null,
      });

      const validAnswers = (p.answers ?? []).filter((a) =>
        Boolean(a.canonical && a.tier && TIERS[a.tier])
      );
      if (validAnswers.length > 0) {
        await db.insert(unlimitedAnswers).values(
          validAnswers.map((a) => ({
            promptId,
            canonical: a.canonical,
            normalized: normalizeAnswer(a.canonical),
            aliasesJson: JSON.stringify(a.aliases ?? []),
            tier: a.tier,
            score: TIERS[a.tier].score,
          }))
        );
      }
    }
    createdCount++;
  }

  return createdCount;
}
