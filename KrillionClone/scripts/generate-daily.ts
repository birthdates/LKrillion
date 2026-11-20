import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../src/lib/db";
import { dailyDives, promptAnswers, prompts } from "../src/lib/db/schema";
import { TIERS, TierId } from "../src/lib/constants";
import { normalizeAnswer } from "../src/lib/normalize";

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

interface DiveFile {
  dives: GeneratedDive[];
}

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function callGeminiBatch(
  apiKey: string,
  startDate: string,
  startDayNumber: number,
  daysCount: number
): Promise<GeneratedDive[]> {
  const models = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
  const promptText = `Generate ${daysCount} consecutive daily dives for LKrillion (a trivia/word-association game), starting at date "${startDate}" (dayNumber ${startDayNumber}).

Return ONLY valid JSON with shape:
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
- Each prompt must have 45-70 valid answers distributed across these exact tiers:
  - "plankton" (5-8): most obvious answers
  - "tooclever" (4-6): cliché "trying to be obscure" picks
  - "schooler" (12-18): solid mid-tier answers
  - "rare" (12-18): uncommon valid answers
  - "deepcut" (8-12): genuinely obscure valid answers
  - "krillion" (2-3): ultra-obscure valid trench-floor gems
- Include common abbreviations/short forms in "aliases".`;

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

    const parsed = JSON.parse(rawText) as DiveFile;
    if (!Array.isArray(parsed.dives) || parsed.dives.length === 0) {
      lastError = new Error(`${model} JSON missing dives array`);
      continue;
    }

    return parsed.dives;
  }

  throw lastError ?? new Error("All Gemini models failed");
}

async function main() {
  loadEnvLocal();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error(
      "Missing GEMINI_API_KEY. Add it to .env.local (get a free key at https://aistudio.google.com/apikey)."
    );
    process.exit(1);
  }

  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const daysCount = Math.min(7, Math.max(1, Number(daysArg?.split("=")[1] ?? 1)));

  const divesPath = path.join(process.cwd(), "data", "dives.json");
  const existingFile: DiveFile = fs.existsSync(divesPath)
    ? (JSON.parse(fs.readFileSync(divesPath, "utf-8")) as DiveFile)
    : { dives: [] };

  const sorted = [...existingFile.dives].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const lastDive = sorted[sorted.length - 1];
  const startDate = lastDive
    ? addDays(lastDive.date, 1)
    : new Date().toISOString().slice(0, 10);
  const startDayNumber = lastDive ? lastDive.dayNumber + 1 : 128;

  console.log(
    `Generating ${daysCount} day(s) starting at ${startDate} (Dive #${startDayNumber}) in 1 batch request...`
  );

  const generated = await callGeminiBatch(
    apiKey,
    startDate,
    startDayNumber,
    daysCount
  );

  const mergedMap = new Map<string, GeneratedDive>();
  for (const d of existingFile.dives) mergedMap.set(d.date, d);
  for (const d of generated) mergedMap.set(d.date, d);

  const mergedDives = Array.from(mergedMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  fs.writeFileSync(
    divesPath,
    JSON.stringify({ dives: mergedDives }, null, 2) + "\n"
  );

  const now = Date.now();
  for (const dive of generated) {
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

    console.log(
      `Generated & seeded Dive #${dive.dayNumber} (${dive.date}) with ${dive.prompts.length} prompts.`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
