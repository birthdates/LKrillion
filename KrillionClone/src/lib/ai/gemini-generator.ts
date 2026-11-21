import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { db } from "../db";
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
} from "../db/schema";
import { TIERS, TierId } from "../game/constants";
import { normalizeAnswer } from "../game/normalize";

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

async function getAvailableDatasetInstructions(): Promise<string> {
  const [moviesRows, placesRows, wikidataRows] = await Promise.all([
    db.select({ total: count() }).from(refMovies),
    db.select({ total: count() }).from(refPlaces),
    db.select({ total: count() }).from(refWikidata),
  ]);

  const moviesCount = moviesRows[0];
  const placesCount = placesRows[0];
  const wikidataCount = wikidataRows[0];

  const templates: string[] = [];
  if ((moviesCount?.total ?? 0) > 0) {
    templates.push(
      `- "imdb_movie": params { "titleType": "movie"|"tvSeries", "minYear"?: number, "maxYear"?: number, "minVotes"?: number, "genre"?: "Action"|"Comedy"|"Drama"|"Horror"|"Sci-Fi"|"Animation", "containsLetter"?: string }`
    );
  }
  if ((placesCount?.total ?? 0) > 0) {
    templates.push(
      `- "geo_place": params { "kind": "country"|"capital", "region"?: "Europe"|"Asia"|"Africa"|"Americas"|"Oceania", "containsLetter"?: string, "startsWith"?: string }`
    );
  }
  if ((wikidataCount?.total ?? 0) > 0) {
    templates.push(
      `- "wikidata_category": params { "category": "dog_breed"|"chemical_element"|"instrument"|"anime", "containsLetter"?: string, "startsWith"?: string }`
    );
  }

  if (templates.length === 0) {
    return "No local reference datasets are synced yet; generate pre-scored 'answers' arrays for all 7 prompts.";
  }

  return `You have these live local dataset templates available (for dataset prompts, set "templateKey" + "params" and leave "answers": []):
${templates.join("\n")}
Mix 3-4 dataset-template prompts (whose text matches the exact filter) and 3-4 creative prompts (with 40-60 pre-scored "answers") per 7-prompt game.`;
}

async function callGeminiJson<T>(promptText: string): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const models = [
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-3.1-flash-lite-preview",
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
            maxOutputTokens: 8192,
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
      return JSON.parse(text) as T;
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(`All Gemini models failed: ${String(lastErr)}`);
}

export async function generateDailyBatch(daysAhead = 7): Promise<number> {
  const latestRows = await db
    .select()
    .from(dailyDives)
    .orderBy(dailyDives.date)
    .limit(1);

  const latest = latestRows[0];
  let startDate = new Date();
  let startDayNumber = 1;

  if (latest) {
    startDate = new Date(`${latest.date}T00:00:00Z`);
    startDate.setUTCDate(startDate.getUTCDate() + 1);
    startDayNumber = latest.dayNumber + 1;
  }

  const datasetGuide = await getAvailableDatasetInstructions();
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

Rules for pre-scored answers (when templateKey is null):
- At least 40 answers per prompt.
- Exactly 1 "krillion" gem.
- 5+ "deepcut"
- 8+ "rare"
- 10+ "schooler"
- 5+ "tooclever"
- 5+ "plankton"`;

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

    for (const p of dive.prompts) {
      const promptId = `${dive.date}:p${p.roundIndex + 1}`;
      await db
        .insert(prompts)
        .values({
          id: promptId,
          date: dive.date,
          roundIndex: p.roundIndex,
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

      const answers = (p.answers ?? []).filter((a) => Boolean(a.canonical && a.tier));
      if (answers.length > 0) {
        await db.insert(promptAnswers).values(
          answers.map((a) => ({
            promptId,
            canonical: a.canonical,
            normalized: normalizeAnswer(a.canonical),
            aliasesJson: JSON.stringify(a.aliases ?? []),
            tier: a.tier,
            score: TIERS[a.tier]?.score ?? 0,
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
  const datasetGuide = await getAvailableDatasetInstructions();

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
- Mix dataset templates (templateKey + params, answers: []) with creative prompts (templateKey: null, answers: 40+).`;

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

    const gameId = crypto.randomUUID();
    await db.insert(unlimitedGames).values({
      id: gameId,
      createdAt: now,
    });

    for (const p of game.prompts.slice(0, 7)) {
      const promptId = `${gameId}:p${p.roundIndex + 1}`;
      await db.insert(unlimitedPrompts).values({
        id: promptId,
        gameId,
        roundIndex: p.roundIndex,
        text: p.text,
        category: p.category ?? null,
        templateKey: p.templateKey ?? null,
        paramsJson: p.params ? JSON.stringify(p.params) : null,
      });

      const validAnswers = (p.answers ?? []).filter((a) => Boolean(a.canonical && a.tier));
      if (validAnswers.length > 0) {
        await db.insert(unlimitedAnswers).values(
          validAnswers.map((a) => ({
            promptId,
            canonical: a.canonical,
            normalized: normalizeAnswer(a.canonical),
            aliasesJson: JSON.stringify(a.aliases ?? []),
            tier: a.tier,
            score: TIERS[a.tier]?.score ?? 0,
          }))
        );
      }
    }
    createdCount++;
  }

  return createdCount;
}
