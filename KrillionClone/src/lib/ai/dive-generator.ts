import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  archivedGames,
  dailyDives,
  diveResults,
  diveSessions,
  promptAnswers,
  prompts,
} from "@/lib/db/schema";
import { TIERS, TierId } from "@/lib/game/constants";
import { normalizeAnswer } from "@/lib/game/normalize";
import { cacheDel } from "@/lib/cache/cache";
import {
  DynamicPromptTheme,
  generateDynamicDailyThemes,
  getRecentSubtopicKeys,
} from "./categories";
import {
  getConstrainedPromptGenerationRules,
  getPromptGenerationRules,
  PromptArchetype,
  TierAnswer,
  validatePromptAnswers,
  ValidationResult,
} from "./tier-validator";

export interface GeneratedAnswer {
  canonical: string;
  aliases?: string[];
  tier: Exclude<TierId, "miss">;
}

export interface GeneratedPromptResult {
  roundIndex: number;
  pillarId: string;
  subtopicKey: string;
  category: string;
  text: string;
  archetype: PromptArchetype;
  answers: GeneratedAnswer[];
  validation: ValidationResult;
}

export interface DailyDiveGenerationResult {
  date: string;
  dayNumber: number;
  prompts: GeneratedPromptResult[];
}

export interface PromptHealthStatus {
  roundIndex: number;
  promptId: string;
  text: string;
  category: string;
  archetype: PromptArchetype;
  answerCount: number;
  valid: boolean;
  reasons: string[];
}

export interface DiveHealthReport {
  date: string;
  exists: boolean;
  dayNumber: number | null;
  complete: boolean;
  validSlotsCount: number;
  slots: PromptHealthStatus[];
}

function cleanJsonText(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/, "").replace(/\s*```$/, "");
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  // Strip trailing commas before closing braces/brackets
  cleaned = cleaned.replace(/,\s*([\]}])/g, "$1");
  return cleaned;
}

function buildDeduplicatedAnswerRows(promptId: string, answers: GeneratedAnswer[]) {
  const seen = new Set<string>();
  const rows: Array<{
    promptId: string;
    canonical: string;
    aliasesJson: string;
    tier: Exclude<TierId, "miss">;
    score: number;
  }> = [];

  for (const a of answers) {
    if (!TIERS[a.tier]) continue;
    const canonical = (a.canonical ?? "").trim();
    if (!canonical) continue;
    const normalized = normalizeAnswer(canonical);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);

    rows.push({
      promptId,
      canonical,
      aliasesJson: JSON.stringify(a.aliases ?? []),
      tier: a.tier,
      score: TIERS[a.tier].score,
    });
  }

  return rows;
}

/**
 * Calls Gemini to generate authoritative pre-scored answer bank for a single prompt theme.
 */
export async function generateSinglePromptAnswers(
  apiKey: string,
  theme: DynamicPromptTheme,
  maxRetries = 4
): Promise<GeneratedAnswer[]> {
  const models = [
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-flash-latest",
  ];
  const isConstrained = theme.archetype === "constrained";
  const minGeneratedCount = isConstrained ? 24 : 55;
  const rules = isConstrained
    ? getConstrainedPromptGenerationRules()
    : getPromptGenerationRules();

  const targetDescription = isConstrained
    ? `TARGET TIERS FOR THIS CONSTRAINED PUZZLE PROMPT (total 26 to 40 answers):
- "krillion": 1 or 2 hyper-obscure / micro-territory answers (+100 pts).
- "deepcut": 5 to 7 lesser-known answers (+85 pts).
- "rare": 5 to 8 uncommon answers (+60 pts).
- "tooclever": 5 to 8 tricky trap answers (+15 pts).
- "schooler": 5 to 8 common answers (+30 pts).
- "plankton": 5 to 8 universally recognizable blurt-out answers (+10 pts, e.g. France, Finland, Fiji) to PROTECT DAILY STREAKS.`
    : `TARGET TIERS FOR THIS EXPANSIVE PROMPT (total 180 to 280 answers):
- "krillion": 10 to 20 trench-floor gems (+100 pts) - hyper-obscure, real, verifiable niche arcana.
- "deepcut": 60 to 95 deep lore answers (+85 pts) - specific named weapons, quest rewards, franchise lore, cult favorites (e.g. Wunderwaffe DG-2, Wabbajack, Soul Reaver, Timor-Leste, Comoros, Vanuatu, Custom Robo).
- "rare": 55 to 85 franchise-staple answers (+60 pts) - recognizable to gamers, fans, or geography enthusiasts (e.g. Needler, Energy Sword, Gravity Gun, Hidden Blade, Keyblade, Blades of Chaos, Bahrain, Brunei, Fiji, Maldives, Fire Emblem, Pikmin).
- "tooclever": 12 to 22 false-obscurity trap answers (+15 pts) - gotchas and clichés (e.g. BFG 9000, Portal Gun, Death Star, Greenland, Puerto Rico).
- "schooler": 25 to 36 common answers (+30 pts) - standard pop-culture/geography (e.g. Master Sword, Buster Sword, Phaser, Ray Gun, Indonesia, Philippines, Cuba, Metroid, Donkey Kong).
- "plankton": 14 to 22 universally obvious blurt-outs (+10 pts) - anyone knows these (e.g. Lightsaber, Mjolnir, Batarang, Captain America's Shield, Japan, United Kingdom, Australia, Super Mario, Pokemon, Zelda) to PROTECT DAILY STREAKS.`;

  let lastFailureReason = "";

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const retryFeedback =
      attempt > 1 && lastFailureReason
        ? `\n\nRETRY FEEDBACK (Previous attempt failed: ${lastFailureReason}. Adjust answer volume and tier distribution to satisfy all requirements.)`
        : "";

    const promptText = `You are generating the authoritative answer bank for LKrillion:
Category: "${theme.category}"
Prompt: "${theme.text}"
Archetype: "${theme.archetype}"
Sample Plankton (Must include as plankton): ${JSON.stringify(theme.samplePlankton)}

${rules}

${targetDescription}${retryFeedback}

Return ONLY valid JSON matching:
{
  "answers": [
    { "canonical": "Answer Name", "aliases": ["alt1"], "tier": "krillion" | "deepcut" | "rare" | "tooclever" | "schooler" | "plankton" }
  ]
}`;

    for (const model of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`;

        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(90_000),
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
          lastFailureReason = `HTTP ${res.status} from ${model}`;
          console.warn(`    [Attempt ${attempt}/${maxRetries}] ${lastFailureReason}`);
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
          lastFailureReason = `Empty response from ${model}`;
          continue;
        }

        const cleaned = cleanJsonText(rawText);
        let parsed: { answers?: GeneratedAnswer[] } = {};
        try {
          parsed = JSON.parse(cleaned) as { answers?: GeneratedAnswer[] };
        } catch {
          // Salvage valid prefix if a large 200+ answer JSON response was truncated
          const lastObjEnd = cleaned.lastIndexOf("}");
          if (lastObjEnd > 0) {
            const salvaged = `${cleaned.slice(0, lastObjEnd + 1)}]}`;
            parsed = JSON.parse(salvaged) as { answers?: GeneratedAnswer[] };
          }
        }

        const generatedCount = parsed?.answers?.length ?? 0;
        if (parsed?.answers && generatedCount >= minGeneratedCount) {
          const validation = validatePromptAnswers({
            roundIndex: theme.roundIndex,
            category: theme.category,
            text: theme.text,
            archetype: theme.archetype,
            answers: parsed.answers as TierAnswer[],
          });

          if (validation.valid) {
            return parsed.answers;
          }

          lastFailureReason = validation.reasons.join("; ");
          console.warn(
            `    [Attempt ${attempt}/${maxRetries}] Round ${theme.roundIndex + 1} validation issue: ${lastFailureReason}`
          );
        } else {
          lastFailureReason = `Generated ${generatedCount} answers, below pre-validation threshold of ${minGeneratedCount}`;
          console.warn(
            `    [Attempt ${attempt}/${maxRetries}] Round ${theme.roundIndex + 1} (${model}) count shortfall: ${lastFailureReason}`
          );
        }
      } catch (err) {
        lastFailureReason = err instanceof Error ? err.message : String(err);
        console.warn(`    [Attempt ${attempt}/${maxRetries}] Answer generation error on ${model}:`, err);
      }
    }
  }

  throw new Error(
    `Failed to generate valid answers for Round ${theme.roundIndex + 1} ("${theme.text}"): ${lastFailureReason}`
  );
}

/**
 * Checks the complete database health of a specific dive date.
 */
export async function auditDiveHealth(targetDate: string): Promise<DiveHealthReport> {
  const diveRows = await db
    .select()
    .from(dailyDives)
    .where(eq(dailyDives.date, targetDate))
    .limit(1);

  const dive = diveRows[0] ?? null;
  if (!dive) {
    return {
      date: targetDate,
      exists: false,
      dayNumber: null,
      complete: false,
      validSlotsCount: 0,
      slots: [],
    };
  }

  const promptRows = await db
    .select()
    .from(prompts)
    .where(eq(prompts.date, targetDate))
    .orderBy(prompts.roundIndex);

  const slots: PromptHealthStatus[] = [];
  let validSlotsCount = 0;

  for (let idx = 0; idx < 7; idx++) {
    const prompt = promptRows.find((p) => p.roundIndex === idx);
    if (!prompt) {
      slots.push({
        roundIndex: idx,
        promptId: `${targetDate}:p${idx + 1}`,
        text: "MISSING",
        category: "MISSING",
        archetype: "expansive",
        answerCount: 0,
        valid: false,
        reasons: ["Prompt row does not exist in prompts table"],
      });
      continue;
    }

    let archetype: PromptArchetype = "expansive";
    try {
      if (prompt.paramsJson) {
        const parsed = JSON.parse(prompt.paramsJson);
        if (parsed.archetype) archetype = parsed.archetype;
      }
    } catch {}

    if (
      archetype === "expansive" &&
      (prompt.text.toLowerCase().includes("letter") ||
        prompt.text.toLowerCase().includes("single-syllable") ||
        prompt.text.toLowerCase().includes("ending in"))
    ) {
      archetype = "constrained";
    }

    const answers = await db
      .select({
        canonical: promptAnswers.canonical,
        tier: promptAnswers.tier,
      })
      .from(promptAnswers)
      .where(eq(promptAnswers.promptId, prompt.id));

    const validation = validatePromptAnswers({
      roundIndex: prompt.roundIndex,
      category: prompt.category ?? undefined,
      text: prompt.text,
      archetype,
      answers: answers as TierAnswer[],
    });

    if (validation.valid) validSlotsCount++;

    slots.push({
      roundIndex: idx,
      promptId: prompt.id,
      text: prompt.text,
      category: prompt.category ?? "Unknown",
      archetype,
      answerCount: answers.length,
      valid: validation.valid,
      reasons: validation.reasons,
    });
  }

  return {
    date: targetDate,
    exists: true,
    dayNumber: dive.dayNumber,
    complete: validSlotsCount === 7,
    validSlotsCount,
    slots,
  };
}

/**
 * Heals a single prompt slot that failed validation or has missing answers.
 */
export async function healPromptSlot(
  apiKey: string,
  targetDate: string,
  roundIndex: number,
  forcedArchetype?: PromptArchetype
): Promise<GeneratedPromptResult> {
  const promptId = `${targetDate}:p${roundIndex + 1}`;
  console.info(`[Heal] Healing slot ${roundIndex + 1} (${promptId}) for ${targetDate}...`);

  // 1. Fetch recent subtopics to avoid repetition
  const recentKeys = await getRecentSubtopicKeys(targetDate);

  // 2. Generate a fresh theme for this single slot
  const isConstrained = forcedArchetype ? forcedArchetype === "constrained" : roundIndex === 3;
  const singleThemes = await generateDynamicDailyThemes({
    apiKey,
    targetDate,
    dayNumber: 1,
    includeConstrained: isConstrained,
    recentSubtopicKeys: recentKeys,
  });

  const chosenTheme = singleThemes[roundIndex] ?? singleThemes[0];
  chosenTheme.roundIndex = roundIndex;

  // 3. Generate authoritative answers
  const answers = await generateSinglePromptAnswers(apiKey, chosenTheme);

  const validation = validatePromptAnswers({
    roundIndex,
    category: chosenTheme.category,
    text: chosenTheme.text,
    archetype: chosenTheme.archetype,
    answers: answers as TierAnswer[],
  });

  // 4. Update prompts table
  await db
    .insert(prompts)
    .values({
      id: promptId,
      date: targetDate,
      roundIndex,
      text: chosenTheme.text,
      category: chosenTheme.category,
      paramsJson: JSON.stringify({
        pillarId: chosenTheme.pillarId,
        subtopicKey: chosenTheme.subtopicKey,
        archetype: chosenTheme.archetype,
        estimatedPoolSize: answers.length,
      }),
    })
    .onConflictDoUpdate({
      target: prompts.id,
      set: {
        text: chosenTheme.text,
        category: chosenTheme.category,
        paramsJson: JSON.stringify({
          pillarId: chosenTheme.pillarId,
          subtopicKey: chosenTheme.subtopicKey,
          archetype: chosenTheme.archetype,
          estimatedPoolSize: answers.length,
        }),
      },
    });

  // 5. Replace prompt answers (deduplicated by normalized canonical)
  await db.delete(promptAnswers).where(eq(promptAnswers.promptId, promptId));

  const answerRows = buildDeduplicatedAnswerRows(promptId, answers);

  if (answerRows.length > 0) {
    await db.insert(promptAnswers).values(answerRows);
  }

  // 6. Bust Redis cache
  await cacheDel(`dive:prompts:${targetDate}`);
  await cacheDel(`dive:active:${targetDate}`);
  await cacheDel("dive:active:today");

  console.info(
    `[Heal] ✓ Slot ${roundIndex + 1} healed with ${answers.length} answers in category "${chosenTheme.category}"`
  );

  return {
    roundIndex,
    pillarId: chosenTheme.pillarId,
    subtopicKey: chosenTheme.subtopicKey,
    category: chosenTheme.category,
    text: chosenTheme.text,
    archetype: chosenTheme.archetype,
    answers,
    validation,
  };
}

/**
 * End-to-end generator for an entire daily dive.
 */
export async function generateDailyDive(
  targetDate: string,
  options: {
    apiKey?: string;
    includeConstrained?: boolean;
    purgeSessionsAndArchive?: boolean;
  } = {}
): Promise<DailyDiveGenerationResult> {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const includeConstrained = options.includeConstrained ?? false;

  // 1. Determine day number
  const existingDive = await db
    .select()
    .from(dailyDives)
    .where(eq(dailyDives.date, targetDate))
    .limit(1);

  let dayNumber = existingDive[0]?.dayNumber;
  if (!dayNumber) {
    const latest = await db
      .select({ dayNumber: dailyDives.dayNumber })
      .from(dailyDives)
      .orderBy(desc(dailyDives.date))
      .limit(1);
    dayNumber = (latest[0]?.dayNumber ?? 128) + 1;
  }

  // 2. Optionally purge player sessions and archived games (e.g. on manual regen)
  if (options.purgeSessionsAndArchive) {
    const sessions = await db
      .select({ runId: diveSessions.runId })
      .from(diveSessions)
      .where(eq(diveSessions.date, targetDate));

    const runIds = sessions.map((s) => s.runId);
    if (runIds.length > 0) {
      await db.delete(diveResults).where(inArray(diveResults.runId, runIds));
      await db.delete(diveSessions).where(eq(diveSessions.date, targetDate));
    }
    await db.delete(archivedGames).where(eq(archivedGames.diveDate, targetDate));

    const oldPrompts = await db
      .select({ id: prompts.id })
      .from(prompts)
      .where(eq(prompts.date, targetDate));
    const promptIds = oldPrompts.map((p) => p.id);
    if (promptIds.length > 0) {
      await db.delete(promptAnswers).where(inArray(promptAnswers.promptId, promptIds));
      await db.delete(prompts).where(eq(prompts.date, targetDate));
    }
  }

  // 3. Phase 1: Dynamic Themes with 14-day anti-repetition memory & granular slot swaps
  const recentKeys = await getRecentSubtopicKeys(targetDate);
  const themes = await generateDynamicDailyThemes({
    apiKey,
    targetDate,
    dayNumber,
    includeConstrained,
    recentSubtopicKeys: recentKeys,
  });

  // 4. Phase 2: Generate Authoritative Answer Banks
  const generatedPrompts: GeneratedPromptResult[] = [];

  for (const theme of themes) {
    const answers = await generateSinglePromptAnswers(apiKey, theme);
    const validation = validatePromptAnswers({
      roundIndex: theme.roundIndex,
      category: theme.category,
      text: theme.text,
      archetype: theme.archetype,
      answers: answers as TierAnswer[],
    });

    generatedPrompts.push({
      roundIndex: theme.roundIndex,
      pillarId: theme.pillarId,
      subtopicKey: theme.subtopicKey,
      category: theme.category,
      text: theme.text,
      archetype: theme.archetype,
      answers,
      validation,
    });
  }

  // 5. Insert into daily_dives
  const resetDate = new Date(`${targetDate}T05:00:00.000Z`);
  resetDate.setUTCDate(resetDate.getUTCDate() + 1);

  await db
    .insert(dailyDives)
    .values({
      date: targetDate,
      dayNumber,
      resetsAt: resetDate.toISOString(),
      createdAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: dailyDives.date,
      set: {
        dayNumber,
        resetsAt: resetDate.toISOString(),
      },
    });

  // 6. Insert prompts & answers
  for (const p of generatedPrompts) {
    const promptId = `${targetDate}:p${p.roundIndex + 1}`;
    await db
      .insert(prompts)
      .values({
        id: promptId,
        date: targetDate,
        roundIndex: p.roundIndex,
        text: p.text,
        category: p.category,
        paramsJson: JSON.stringify({
          pillarId: p.pillarId,
          subtopicKey: p.subtopicKey,
          archetype: p.archetype,
          estimatedPoolSize: p.answers.length,
        }),
      })
      .onConflictDoUpdate({
        target: prompts.id,
        set: {
          text: p.text,
          category: p.category,
          paramsJson: JSON.stringify({
            pillarId: p.pillarId,
            subtopicKey: p.subtopicKey,
            archetype: p.archetype,
            estimatedPoolSize: p.answers.length,
          }),
        },
      });

    await db.delete(promptAnswers).where(eq(promptAnswers.promptId, promptId));

    const answerRows = buildDeduplicatedAnswerRows(promptId, p.answers);

    if (answerRows.length > 0) {
      await db.insert(promptAnswers).values(answerRows);
    }
  }

  // 7. Flush caches
  await cacheDel("dive:active:today");
  await cacheDel(`dive:active:${targetDate}`);
  await cacheDel(`dive:prompts:${targetDate}`);
  await cacheDel("leaderboards:daily:v1");
  await cacheDel(`distribution:daily:${targetDate}`);

  return {
    date: targetDate,
    dayNumber,
    prompts: generatedPrompts,
  };
}
