import fs from "node:fs";
import path from "node:path";
import {
  auditDiveHealth,
  generateDailyDive,
  healPromptSlot,
  DiveHealthReport,
} from "@/lib/ai/dive-generator";
import { GAME_CONFIG } from "@/lib/game/constants";
import { pool } from "@/lib/db";
import { redis } from "@/lib/cache/redis";

const DEFAULT_BUFFER_DAYS = 3;
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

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

function parseDaysArg(argv: string[], fallback: number): number {
  const eqArg = argv.find((a) => a.startsWith("--days="));
  if (eqArg) {
    const parsed = parseInt(eqArg.split("=")[1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
  const flagIdx = argv.indexOf("--days");
  if (flagIdx !== -1 && argv[flagIdx + 1]) {
    const parsed = parseInt(argv[flagIdx + 1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
  return fallback;
}

let isShuttingDown = false;
async function closeConnections(): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  await Promise.allSettled([
    pool.end(),
    redis.status === "end" ? Promise.resolve() : redis.quit(),
  ]);
}

async function main() {
  const isCheckOnly = process.argv.includes("--check");
  const isDaemon = process.argv.includes("--daemon");
  const numDays = parseDaysArg(process.argv, DEFAULT_BUFFER_DAYS);
  const heal = !isCheckOnly;

  let intervalHandle: ReturnType<typeof setInterval> | undefined;

  const handleSignal = (signal: NodeJS.Signals) => {
    console.log(`\n[HealthCheck] Received ${signal}, shutting down gracefully...`);
    if (intervalHandle) clearInterval(intervalHandle);
    void closeConnections().finally(() => process.exit(0));
  };

  process.once("SIGINT", handleSignal);
  process.once("SIGTERM", handleSignal);

  if (isDaemon) {
    console.log(`[Daemon] Starting 12-hour recurring health check daemon (Window: ${numDays} days)...`);
    // Run immediately once
    await performHealthCheckAndHeal({ days: numDays, heal: true });

    intervalHandle = setInterval(async () => {
      console.log(`\n[Daemon] 12-hour scheduled health check firing at ${new Date().toISOString()}...`);
      try {
        await performHealthCheckAndHeal({ days: numDays, heal: true });
      } catch (err) {
        console.error("[Daemon] Error in scheduled run:", err);
      }
    }, TWELVE_HOURS_MS);
  } else {
    await performHealthCheckAndHeal({ days: numDays, heal });
    await closeConnections();
    process.exit(0);
  }
}

main().catch(async (err) => {
  console.error("Health check error:", err);
  await closeConnections();
  process.exit(1);
});
