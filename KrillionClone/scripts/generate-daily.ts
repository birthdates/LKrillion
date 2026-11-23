import fs from "node:fs";
import path from "node:path";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, promptAnswers, prompts } from "@/lib/db/schema";
import { GAME_CONFIG, TIERS, TierId } from "@/lib/game/constants";
import { normalizeAnswer } from "@/lib/game/normalize";
import { cacheDel } from "@/lib/cache/cache";
import {
  getPromptGenerationRules,
  validatePromptAnswers,
  TierAnswer,
} from "@/lib/ai/tier-validator";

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
loadEnvLocal();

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
  const models = [
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ];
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

${getPromptGenerationRules()}`;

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

    const parsed = JSON.parse(rawText) as { dives: GeneratedDive[] };
    if (!Array.isArray(parsed.dives) || parsed.dives.length === 0) {
      lastError = new Error(`${model} JSON missing dives array`);
      continue;
    }

    return parsed.dives;
  }

  throw lastError ?? new Error("All Gemini models failed");
}

async function rerollSinglePrompt(
  apiKey: string,
  candidate: GeneratedPrompt,
  category: string,
  roundIndex: number,
  maxRetries = 5
): Promise<GeneratedPrompt> {
  let current = candidate;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const validation = validatePromptAnswers({
      ...current,
      answers: current.answers as TierAnswer[],
    });

    if (validation.valid) {
      return current;
    }

    console.warn(
      `[TierValidator] Round ${roundIndex + 1} ("${current.text || "unnamed"}") failed validation (attempt ${attempt}/${maxRetries}): ${validation.reasons.join("; ")}. Re-rolling slot in category "${category}"...`
    );

    const models = [
      "gemini-flash-lite-latest",
      "gemini-3.5-flash-lite",
      "gemini-3.8-flash",
    ];
    const promptText = `Generate a single expansive replacement prompt with 65–85 valid answers (Round ${roundIndex + 1}) for LKrillion in category "${category}".
The previous candidate failed validation: ${validation.reasons.join("; ")}.

${getPromptGenerationRules()}

Return ONLY valid JSON:
{
  "prompt": {
    "roundIndex": ${roundIndex},
    "category": "${category}",
    "text": "Name a...",
    "answers": [
      { "canonical": "...", "aliases": [], "tier": "krillion" }
    ]
  }
}`;

    for (const model of models) {
      try {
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

        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const raw = data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw) as { prompt: GeneratedPrompt };
        if (parsed?.prompt?.answers?.length) {
          current = parsed.prompt;
          break;
        }
      } catch {
        // Try next model
      }
    }
  }

  return current;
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

  const clientId = process.GOOGLE_CLIENT_ID?.trim();
  if (!clientId)
  {
    console.error(
      "Missing GOOGLE_CLIENT_ID. Add it to .env.local (find it at https://console.cloud.google.com/](https://console.cloud.google.com/)."
    );
    process.exit(1);
  }

  const clientSecret = process.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientSecret)
  {
    console.error(
      "Missing GOOGLE_CLIENT_SECRET. Add it to .env.local (find it at https://console.cloud.google.com/](https://console.cloud.google.com/)."
    );
    process.exit(1);
  }

  const cookieSecret = process.PLAYER_COOKIE_SECRET?.trim();
  if (!cookieSecret)
  {
    console.error(
      "Missing PLAYER_COOKIE_SECRET. Generate long random string and add it to .env.local."
    );
    process.exit(1);
  }

  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const daysCount = Math.min(7, Math.max(1, Number(daysArg?.split("=")[1] ?? 1)));

  const dateArg = process.argv.find((a) => a.startsWith("--date="));
  const todayFlag = process.argv.includes("--today");

  let startDate: string;
  let startDayNumber: number;

  const nowUtc = new Date();
  const shifted = new Date(
    nowUtc.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * 60 * 60 * 1000
  );
  const actualToday = shifted.toISOString().slice(0, 10);

  if (todayFlag || dateArg?.split("=")[1] === "today") {
    startDate = actualToday;
    const existing = await db
      .select()
      .from(dailyDives)
      .where(eq(dailyDives.date, startDate))
      .limit(1);
    startDayNumber = existing[0]?.dayNumber ?? 128;
  } else if (dateArg) {
    startDate = dateArg.split("=")[1];
    const existing = await db
      .select()
      .from(dailyDives)
      .where(eq(dailyDives.date, startDate))
      .limit(1);
    startDayNumber = existing[0]?.dayNumber ?? 128;
  } else {
    const latestDives = await db
      .select()
      .from(dailyDives)
      .orderBy(desc(dailyDives.date))
      .limit(1);
    const lastDive = latestDives[0];
    startDate = lastDive ? addDays(lastDive.date, 1) : actualToday;
    startDayNumber = lastDive ? lastDive.dayNumber + 1 : 128;
  }

  console.log(
    `Generating ${daysCount} day(s) starting at ${startDate} (Dive #${startDayNumber}) in 1 batch request...`
  );

  const generated = await callGeminiBatch(
    apiKey,
    startDate,
    startDayNumber,
    daysCount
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

    const finalPrompts: GeneratedPrompt[] = [];
    for (let i = 0; i < dive.prompts.length; i++) {
      const p = dive.prompts[i];
      const category =
        p.category ??
        [
          "Geography",
          "Movies",
          "Music",
          "Science",
          "Food",
          "Pop Culture",
          "Animals",
        ][i % 7];
      const validated = await rerollSinglePrompt(
        apiKey,
        p,
        category,
        p.roundIndex ?? i
      );
      finalPrompts.push(validated);
    }

    for (const p of finalPrompts) {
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

    // Evict cached active dive and prompts so the app serves fresh questions immediately
    await cacheDel("dive:active:today");
    await cacheDel(`dive:active:${dive.date}`);
    await cacheDel(`dive:prompts:${dive.date}`);
    await cacheDel("leaderboards:daily:v1");
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
