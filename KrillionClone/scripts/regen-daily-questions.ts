import fs from "node:fs";
import path from "node:path";
import { generateDailyDive } from "@/lib/ai/dive-generator";
import { GAME_CONFIG } from "@/lib/game/constants";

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

function parsePositiveIntFlag(args: string[], names: string[]): number | null {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    for (const name of names) {
      if (arg.startsWith(`${name}=`)) {
        const raw = arg.slice(name.length + 1).trim();
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isInteger(parsed) || parsed < 1 || String(parsed) !== raw) {
          console.error(`Invalid value for ${name}: "${raw}". Expected a positive integer (e.g. ${name}=5).`);
          process.exit(1);
        }
        return parsed;
      }
      if (arg === name) {
        const raw = args[i + 1]?.trim();
        const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
        if (!raw || !Number.isInteger(parsed) || parsed < 1 || String(parsed) !== raw) {
          console.error(`Invalid value for ${name}: "${raw ?? ""}". Expected a positive integer (e.g. ${name} 5).`);
          process.exit(1);
        }
        return parsed;
      }
    }
  }
  return null;
}

function getLastNDates(anchorDateStr: string, count: number): string[] {
  const [year, month, day] = anchorDateStr.split("-").map((v) => Number.parseInt(v, 10));
  if (!year || !month || !day) {
    console.error(`Invalid date format: "${anchorDateStr}". Expected YYYY-MM-DD.`);
    process.exit(1);
  }
  const anchorUtc = Date.UTC(year, month - 1, day);
  const dates: string[] = [];
  // Build chronologically (oldest -> newest) so the 14-day anti-repetition blacklist chains cleanly
  for (let offset = count - 1; offset >= 0; offset--) {
    const d = new Date(anchorUtc - offset * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error(
      "Missing GEMINI_API_KEY in .env.local. Get a free key at https://aistudio.google.com/apikey"
    );
    process.exit(1);
  }

  // Parse CLI args
  const args = process.argv.slice(2);
  const dateArg = args.find((a) => a.startsWith("--date="));
  const lastCount = parsePositiveIntFlag(args, ["--last", "--days"]) ?? 1;
  const forceConstrained = args.includes("--constrained");
  const forceExpansive = args.includes("--expansive-only");

  const nowUtc = new Date();
  const shifted = new Date(
    nowUtc.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * 60 * 60 * 1000
  );
  const anchorDate = dateArg
    ? dateArg.split("=")[1].trim()
    : shifted.toISOString().slice(0, 10);

  const targetDates = getLastNDates(anchorDate, lastCount);

  if (targetDates.length > 1) {
    console.log(`\n============================================================`);
    console.log(`🌊 LKRILLION: REGENERATING LAST ${targetDates.length} DAILY DIVES`);
    console.log(`   Range: ${targetDates[0]} → ${targetDates[targetDates.length - 1]}`);
    console.log(`============================================================\n`);
  }

  for (let idx = 0; idx < targetDates.length; idx++) {
    const targetDate = targetDates[idx];
    const includeConstrained = forceConstrained
      ? true
      : forceExpansive
      ? false
      : Math.random() < 0.5;

    const batchPrefix =
      targetDates.length > 1 ? `[${idx + 1}/${targetDates.length}] ` : "";

    console.log(`\n============================================================`);
    console.log(`🌊 ${batchPrefix}LKRILLION: REGENERATE DAILY DIVE (${targetDate})`);
    console.log(
      `   Config: ${
        includeConstrained
          ? "6 Expansive + 1 Constrained Puzzle"
          : "7 Expansive Rounds"
      }`
    );
    console.log(`   Memory: 14-Day Anti-Repetition Subtopic Blacklist Active`);
    console.log(`============================================================\n`);

    console.log(`[1/3] Generating fresh dynamic categories and prompts with Gemini...`);
    const result = await generateDailyDive(targetDate, {
      apiKey,
      includeConstrained,
      purgeSessionsAndArchive: true, // Wipes sessions & archive so everyone plays fresh
    });

    console.log(`\n[2/3] Verified all 7 answer banks in database.`);
    console.log(`\n[3/3] Purged previous sessions, saved archives, and Redis caches.`);

    console.log(`\n============================================================`);
    console.log(`🎉 SUCCESS! Dive #${result.dayNumber} (${result.date}) is regenerated and live!`);
    console.log(`============================================================\n`);

    for (let i = 0; i < result.prompts.length; i++) {
      const p = result.prompts[i];
      const k = p.answers
        .filter((a) => a.tier === "krillion")
        .map((a) => a.canonical);
      const plk = p.answers
        .filter((a) => a.tier === "plankton")
        .slice(0, 3)
        .map((a) => a.canonical);
      console.log(
        `Round ${i + 1} [${p.category}] (${p.archetype}): "${p.text}" (${p.answers.length} answers)`
      );
      console.log(`   🫧 Top Plankton (streak keepers): ${plk.join(", ")}`);
      console.log(`   💎 Krillion gems: ${k.join(", ")}`);
    }
    console.log("");
  }

  if (targetDates.length > 1) {
    console.log(
      `✅ Finished regenerating ${targetDates.length} daily dives (${targetDates[0]} → ${targetDates[targetDates.length - 1]}).\n`
    );
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Error regenerating dive:", err);
  process.exit(1);
});
