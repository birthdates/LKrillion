import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../src/lib/db";
import { dailyDives, promptAnswers, prompts } from "../src/lib/db/schema";
import { TIERS, TierId } from "../src/lib/game/constants";
import { normalizeAnswer } from "../src/lib/game/normalize";

interface SeedAnswer {
  canonical: string;
  aliases?: string[];
  tier: Exclude<TierId, "miss"> | "miss";
}

interface SeedPrompt {
  roundIndex: number;
  category?: string;
  text: string;
  answers: SeedAnswer[];
}

interface SeedDive {
  date: string;
  dayNumber: number;
  prompts: SeedPrompt[];
}

interface SeedFile {
  dives: SeedDive[];
}

function tierScore(tier: string): number {
  if (tier === "miss") return 0;
  return TIERS[tier as keyof typeof TIERS]?.score ?? 0;
}

async function main() {
  const filePath = path.join(process.cwd(), "data", "dives.json");
  if (!fs.existsSync(filePath)) {
    console.log(`[Seed] Seed file not found at ${filePath}. Nothing to seed.`);
    console.log(`[Seed] Tip: Generate questions with 'npm run generate' or copy prompts/gemini-pack-generator.md into Gemini web and save the output to data/dives.json.`);
    return;
  }

  const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as SeedFile;
  const now = Date.now();

  for (const dive of raw.dives) {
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
        })
        .onConflictDoUpdate({
          target: prompts.id,
          set: {
            text: p.text,
            category: p.category ?? null,
          },
        });

      // Replace answer bank cleanly for this prompt
      await db
        .delete(promptAnswers)
        .where(eq(promptAnswers.promptId, promptId));

      const validAnswers = p.answers.filter((a) => a.tier !== "miss");
      if (validAnswers.length > 0) {
        await db.insert(promptAnswers).values(
          validAnswers.map((a) => ({
            promptId,
            canonical: a.canonical,
            normalized: normalizeAnswer(a.canonical),
            aliasesJson: JSON.stringify(a.aliases ?? []),
            tier: a.tier,
            score: tierScore(a.tier),
          }))
        );
      }
    }

    console.log(
      `Seeded Dive #${dive.dayNumber} (${dive.date}) with ${dive.prompts.length} prompts.`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
