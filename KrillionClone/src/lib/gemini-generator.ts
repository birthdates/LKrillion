import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { db } from "./db";
import {
  dailyDives,
  promptAnswers,
  prompts,
  unlimitedAnswers,
  unlimitedGames,
  unlimitedPrompts,
} from "./db/schema";
import { TIERS, TierId } from "./constants";
import { normalizeAnswer } from "./normalize";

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
  answers: GeneratedAnswer[];
}

interface GeneratedDive {
  date: string;
  dayNumber: number;
  prompts: GeneratedPrompt[];
}

interface GeneratedUnlimitedGame {
  prompts: GeneratedPrompt[];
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
  let lastError: Error | null = null;

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: promptText }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.9,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      lastError = new Error(`${model} HTTP ${res.status}: ${errText}`);
      continue;
    }

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawText = data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? "")
      .join("")
      .trim();

    if (!rawText) {
      lastError = new Error(`${model} returned empty content`);
      continue;
    }

    return JSON.parse(rawText) as T;
  }

  throw lastError ?? new Error("All Gemini models failed");
}

export async function generateDailyWeek(
  startDate: string,
  startDayNumber: number,
  daysCount = 7
): Promise<number> {
  const promptText = `Generate ${daysCount} consecutive daily dives for LKrillion (a trivia/word-association game), starting at date "${startDate}" (dayNumber ${startDayNumber}).

Return ONLY valid JSON:
{
  "dives": [
    {
      "date": "YYYY-MM-DD",
      "dayNumber": number,
      "prompts": [
        {
          "roundIndex": 0,
          "category": "Geography",
          "text": "Name a...",
          "answers": [
            { "canonical": "Answer", "aliases": ["alt"], "tier": "plankton" }
          ]
        }
      ]
    }
  ]
}

Rules:
- Exactly 7 prompts per day (roundIndex 0..6) across varied categories (Geography, Movies, Music, Science, Food, Pop Culture, Animals).
- Each prompt must have 40-65 valid answers across:
  "plankton" (5-8), "tooclever" (4-6), "schooler" (12-16), "rare" (12-16), "deepcut" (6-10), "krillion" (2-3).
- Include common abbreviations/short forms in "aliases".`;

  const parsed = await callGeminiJson<{ dives: GeneratedDive[] }>(promptText);
  if (!Array.isArray(parsed.dives) || parsed.dives.length === 0) {
    throw new Error("Gemini returned no dives");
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
        set: { dayNumber: dive.dayNumber, resetsAt: resetDate.toISOString() },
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
        })
        .onConflictDoUpdate({
          target: prompts.id,
          set: { text: p.text, category: p.category ?? null },
        });

      await db
        .delete(promptAnswers)
        .where(eq(promptAnswers.promptId, promptId));

      const rows = p.answers
        .filter((a) => TIERS[a.tier])
        .map((a) => ({
          promptId,
          canonical: a.canonical,
          normalized: normalizeAnswer(a.canonical),
          aliasesJson: JSON.stringify(a.aliases ?? []),
          tier: a.tier,
          score: TIERS[a.tier].score,
        }));

      if (rows.length > 0) {
        await db.insert(promptAnswers).values(rows);
      }
    }
  }

  // Also keep data/dives.json in sync when writable
  try {
    const divesPath = path.join(process.cwd(), "data", "dives.json");
    const existing = fs.existsSync(divesPath)
      ? (JSON.parse(fs.readFileSync(divesPath, "utf-8")) as {
          dives: GeneratedDive[];
        })
      : { dives: [] };
    const map = new Map<string, GeneratedDive>();
    for (const d of existing.dives) map.set(d.date, d);
    for (const d of parsed.dives) map.set(d.date, d);
    const merged = Array.from(map.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    fs.writeFileSync(divesPath, JSON.stringify({ dives: merged }, null, 2));
  } catch {
    // ignore read-only FS
  }

  return parsed.dives.length;
}

/**
 * Generates up to `batchSize` (default 10) pooled Unlimited games in 1 Gemini call,
 * respecting the global MAX_UNLIMITED_POOL (50,000) cap.
 */
export async function generateUnlimitedBatch(batchSize = 10): Promise<number> {
  const poolRow = await db
    .select({ total: count() })
    .from(unlimitedGames)
    .get();
  const currentPool = poolRow?.total ?? 0;

  if (currentPool >= MAX_UNLIMITED_POOL) {
    return 0;
  }

  const toCreate = Math.min(batchSize, MAX_UNLIMITED_POOL - currentPool);
  const promptText = `Generate ${toCreate} distinct random 7-prompt trivia games for LKrillion Unlimited mode.

Return ONLY valid JSON:
{
  "games": [
    {
      "prompts": [
        {
          "roundIndex": 0,
          "category": "Geography",
          "text": "Name a...",
          "answers": [
            { "canonical": "Answer", "aliases": ["alt"], "tier": "plankton" }
          ]
        }
      ]
    }
  ]
}

Rules:
- Exactly 7 prompts per game (roundIndex 0..6) across diverse topics (Geography, Movies, Music, Science, Food, Sports, History, Animals, Wordplay).
- Make prompts creative, varied, and distinct from each other.
- Each prompt must have 30-50 valid answers distributed across:
  "plankton" (4-6), "tooclever" (3-5), "schooler" (10-14), "rare" (8-12), "deepcut" (5-8), "krillion" (1-2).
- Include common abbreviations/short forms in "aliases".`;

  const parsed = await callGeminiJson<{ games: GeneratedUnlimitedGame[] }>(
    promptText
  );

  if (!Array.isArray(parsed.games) || parsed.games.length === 0) {
    throw new Error("Gemini returned no unlimited games");
  }

  const now = Date.now();
  let created = 0;

  for (const game of parsed.games.slice(0, toCreate)) {
    const gameId = crypto.randomUUID();
    await db.insert(unlimitedGames).values({
      id: gameId,
      createdAt: now,
    });

    for (const p of game.prompts) {
      const promptId = `${gameId}:p${p.roundIndex + 1}`;
      await db.insert(unlimitedPrompts).values({
        id: promptId,
        gameId,
        roundIndex: p.roundIndex,
        text: p.text,
        category: p.category ?? null,
      });

      const rows = p.answers
        .filter((a) => TIERS[a.tier])
        .map((a) => ({
          promptId,
          canonical: a.canonical,
          normalized: normalizeAnswer(a.canonical),
          aliasesJson: JSON.stringify(a.aliases ?? []),
          tier: a.tier,
          score: TIERS[a.tier].score,
        }));

      if (rows.length > 0) {
        await db.insert(unlimitedAnswers).values(rows);
      }
    }
    created++;
  }

  return created;
}
