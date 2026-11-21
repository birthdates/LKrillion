import fs from "node:fs";
import path from "node:path";
import { generateDailyDive } from "../src/lib/ai/dive-generator";
import { GAME_CONFIG } from "../src/lib/game/constants";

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

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error(
      "Missing GEMINI_API_KEY in .env.local. Get a free key at https://aistudio.google.com/apikey"
    );
    process.exit(1);
  }

  // Parse CLI args
  const dateArg = process.argv.find((a) => a.startsWith("--date="));
  const forceConstrained = process.argv.includes("--constrained");
  const forceExpansive = process.argv.includes("--expansive-only");

  const includeConstrained = forceConstrained
    ? true
    : forceExpansive
    ? false
    : Math.random() < 0.5;

  const nowUtc = new Date();
  const shifted = new Date(
    nowUtc.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * 60 * 60 * 1000
  );
  const targetDate = dateArg ? dateArg.split("=")[1].trim() : shifted.toISOString().slice(0, 10);

  console.log(`\n============================================================`);
  console.log(`🌊 LKRILLION: REGENERATE DAILY DIVE (${targetDate})`);
  console.log(`   Config: ${includeConstrained ? "6 Expansive + 1 Constrained Puzzle" : "7 Expansive Rounds"}`);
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
    const k = p.answers.filter((a) => a.tier === "krillion").map((a) => a.canonical);
    const plk = p.answers.filter((a) => a.tier === "plankton").slice(0, 3).map((a) => a.canonical);
    console.log(`Round ${i + 1} [${p.category}] (${p.archetype}): "${p.text}" (${p.answers.length} answers)`);
    console.log(`   🫧 Top Plankton (streak keepers): ${plk.join(", ")}`);
    console.log(`   💎 Krillion gems: ${k.join(", ")}`);
  }
  console.log("");
  process.exit(0);
}

main().catch((err) => {
  console.error("Error regenerating dive:", err);
  process.exit(1);
});
