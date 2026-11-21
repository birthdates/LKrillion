import { desc, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { dailyDives, schedulerState } from "../db/schema";
import { generateDailyBatch } from "../ai/gemini-generator";
import { cacheDel } from "../cache/cache";

const globalForScheduler = globalThis as unknown as {
  __lkrillionSchedulerStarted?: boolean;
  __lkrillionSchedulerRunning?: boolean;
};

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Check every hour

function getEstParts(now = new Date()) {
  const estMs = now.getTime() - 5 * 60 * 60 * 1000;
  const est = new Date(estMs);
  return {
    dateStr: est.toISOString().slice(0, 10),
    dayOfWeek: est.getUTCDay(), // 0 = Sun, 5 = Fri
    hour: est.getUTCHours(),
  };
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getMostRecentFridayEstDate(now = new Date()): string {
  const { dateStr, dayOfWeek } = getEstParts(now);
  const diffToFriday = (dayOfWeek - 5 + 7) % 7;
  return addDays(dateStr, -diffToFriday);
}

export async function runScheduledCheck() {
  if (globalForScheduler.__lkrillionSchedulerRunning) return;
  if (!process.env.GEMINI_API_KEY?.trim()) return;

  globalForScheduler.__lkrillionSchedulerRunning = true;
  try {
    const now = new Date();
    const { dateStr: todayEst } = getEstParts(now);
    const mostRecentFriday = getMostRecentFridayEstDate(now);

    const upcoming = await db
      .select({ date: dailyDives.date, dayNumber: dailyDives.dayNumber })
      .from(dailyDives)
      .where(gte(dailyDives.date, todayEst));

    const lastRunRows = await db
      .select()
      .from(schedulerState)
      .where(eq(schedulerState.key, "last_friday_week_date"))
      .limit(1);

    const lastRunRow = lastRunRows[0];
    const needsCatchUp = upcoming.length === 0;
    const needsFridayRun =
      lastRunRow?.value !== mostRecentFriday && upcoming.length < 7;

    if (!needsCatchUp && !needsFridayRun) {
      return;
    }

    const latestDiveRows = await db
      .select()
      .from(dailyDives)
      .orderBy(desc(dailyDives.date))
      .limit(1);

    const latestDive = latestDiveRows[0];
    const startDate =
      !latestDive || latestDive.date < todayEst
        ? todayEst
        : addDays(latestDive.date, 1);
    const startDayNumber = latestDive ? latestDive.dayNumber + 1 : 128;

    console.log(
      `[LKrillion Scheduler] Generating daily dives starting ${startDate} (Dive #${startDayNumber})...`
    );

    const created = await generateDailyBatch(7);

    await db
      .insert(schedulerState)
      .values({
        key: "last_friday_week_date",
        value: mostRecentFriday,
        updatedAt: Date.now(),
      })
      .onConflictDoUpdate({
        target: schedulerState.key,
        set: { value: mostRecentFriday, updatedAt: Date.now() },
      });

    console.log(
      `[LKrillion Scheduler] Generated ${created} daily dives in PostgreSQL.`
    );
  } catch (err) {
    console.error("[LKrillion Scheduler] Failed scheduled check:", err);
  } finally {
    globalForScheduler.__lkrillionSchedulerRunning = false;
  }
}

function getMsUntilNextMidnightEst(): number {
  const now = new Date();
  const next = new Date(now);
  // 12:00 AM EST = 05:00:00.000Z UTC
  if (now.getUTCHours() < 5) {
    next.setUTCHours(5, 0, 0, 0);
  } else {
    next.setUTCDate(next.getUTCDate() + 1);
    next.setUTCHours(5, 0, 0, 0);
  }
  return Math.max(1000, next.getTime() - now.getTime());
}

export function startDailyScheduler() {
  if (globalForScheduler.__lkrillionSchedulerStarted) return;
  globalForScheduler.__lkrillionSchedulerStarted = true;

  // Initial startup check after 5s
  setTimeout(() => {
    runScheduledCheck().catch(() => {});
  }, 5_000);

  // Exact 12:00 AM EST (05:00 UTC) daily trigger
  const scheduleMidnightTrigger = () => {
    const delay = getMsUntilNextMidnightEst();
    console.log(
      `[LKrillion Scheduler] Next 12:00 AM EST dive reset scheduled in ${Math.round(delay / 60000)} minutes.`
    );
    setTimeout(async () => {
      console.log(
        `[LKrillion Scheduler] 12:00 AM EST triggered! Invalidating cache and ensuring dives...`
      );
      try {
        await cacheDel("dive:active:today");
        await cacheDel("leaderboards:daily:v1");
        await runScheduledCheck();
      } catch (err) {
        console.error("[LKrillion Scheduler] Midnight run error:", err);
      }
      scheduleMidnightTrigger();
    }, delay);
  };

  scheduleMidnightTrigger();

  // Hourly safety check in background
  setInterval(() => {
    runScheduledCheck().catch(() => {});
  }, CHECK_INTERVAL_MS);
}

export const startWeeklyScheduler = startDailyScheduler;
