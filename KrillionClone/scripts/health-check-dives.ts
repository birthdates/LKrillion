import fs from "node:fs";
import path from "node:path";
import {
  auditDiveHealth,
  generateDailyDive,
  healPromptSlot,
  DiveHealthReport,
} from "../src/lib/ai/dive-generator";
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

function getBufferDates(numDays = 3): string[] {
  const dates: string[] = [];
  const nowUtc = new Date();
  const shifted = new Date(
    nowUtc.getTime() - GAME_CONFIG.DAILY_RESET_UTC_HOUR * 60 * 60 * 1000
  );

  for (let i = 0; i < numDays; i++) {
    const d = new Date(shifted.getTime() + i * 24 * 60 * 60 * 1000);
    dates.push(d.toISOString().slice(0, 10));
  }

  return dates;
}

async function performHealthCheckAndHeal(options: {
  days: number;
  heal: boolean;
}): Promise<void> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey && options.heal) {
    console.error("Missing GEMINI_API_KEY in .env.local.");
    process.exit(1);
  }

  const targetDates = getBufferDates(options.days);

  console.log(`\n============================================================`);
  console.log(`🩺 LKRILLION: DIVE HEALTH CHECK & BUFFER MANAGER`);
  console.log(`   Buffer Window: ${options.days} days (${targetDates.join(", ")})`);
  console.log(`   Mode: ${options.heal ? "Heal & Auto-Generate" : "Read-Only Audit"}`);
  console.log(`============================================================\n`);

  for (let dayOffset = 0; dayOffset < targetDates.length; dayOffset++) {
    const dateStr = targetDates[dayOffset];
    const isTomorrow = dayOffset === 1;
    // Space constrained rounds so they don't land on consecutive days (e.g. Day 2 has constrained)
    const includeConstrained = isTomorrow;

    console.log(`--- [Day ${dayOffset + 1}/${targetDates.length}] Checking Dive Date: ${dateStr} ---`);
    let report: DiveHealthReport = await auditDiveHealth(dateStr);

    if (!report.exists || report.validSlotsCount === 0) {
      console.log(`  ❌ Dive ${dateStr} is missing or has 0 valid rounds.`);
      if (options.heal && apiKey) {
        console.log(`  ⚡ Generating fresh 7-round dive for ${dateStr} (Constrained: ${includeConstrained})...`);
        await generateDailyDive(dateStr, {
          apiKey,
          includeConstrained,
          purgeSessionsAndArchive: false,
        });
        report = await auditDiveHealth(dateStr);
        console.log(`  ✓ Successfully generated and verified dive for ${dateStr}!`);
      }
    } else if (!report.complete) {
      console.log(`  ⚠️ Dive ${dateStr} is INCOMPLETE (${report.validSlotsCount}/7 valid rounds).`);

      for (const slot of report.slots) {
        if (!slot.valid) {
          console.log(
            `    - Round ${slot.roundIndex + 1} (${slot.promptId}) INVALID: ${slot.reasons.join("; ")}`
          );

          if (options.heal && apiKey) {
            console.log(`    ⚡ Healing Round ${slot.roundIndex + 1}...`);
            await healPromptSlot(apiKey, dateStr, slot.roundIndex, slot.archetype);
          }
        } else {
          console.log(
            `    ✓ Round ${slot.roundIndex + 1} [${slot.category}] (${slot.answerCount} answers)`
          );
        }
      }

      if (options.heal) {
        report = await auditDiveHealth(dateStr);
        console.log(
          `  ✓ Dive ${dateStr} health status after healing: ${report.validSlotsCount}/7 valid.`
        );
      }
    } else {
      console.log(`  ✅ Dive ${dateStr} is 100% HEALTHY & READY (${report.validSlotsCount}/7 rounds):`);
      for (const s of report.slots) {
        console.log(`     Round ${s.roundIndex + 1} [${s.category}] (${s.answerCount} answers)`);
      }
    }
    console.log("");
  }

  console.log(`============================================================`);
  console.log(`✨ Buffer check complete. All dates in window verified.`);
  console.log(`============================================================\n`);
}

async function main() {
  const isCheckOnly = process.argv.includes("--check");
  const isDaemon = process.argv.includes("--daemon");
  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const numDays = daysArg ? parseInt(daysArg.split("=")[1], 10) : 3;

  const heal = !isCheckOnly;

  if (isDaemon) {
    console.log(`[Daemon] Starting 12-hour recurring health check daemon (Window: ${numDays} days)...`);
    // Run immediately once
    await performHealthCheckAndHeal({ days: numDays, heal: true });

    // 12 hours = 12 * 60 * 60 * 1000 ms
    const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
    setInterval(async () => {
      console.log(`\n[Daemon] 12-hour scheduled health check firing at ${new Date().toISOString()}...`);
      try {
        await performHealthCheckAndHeal({ days: numDays, heal: true });
      } catch (err) {
        console.error("[Daemon] Error in scheduled run:", err);
      }
    }, TWELVE_HOURS_MS);
  } else {
    await performHealthCheckAndHeal({ days: numDays, heal });
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Health check error:", err);
  process.exit(1);
});
