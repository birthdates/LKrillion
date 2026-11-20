import { desc, eq, gte } from "drizzle-orm";
import { db } from "./db";
import { dailyDives, schedulerState } from "./db/schema";
import { generateDailyWeek } from "./gemini-generator";

const globalForScheduler = globalThis as unknown as {
  __lkrillionSchedulerStarted?: boolean;
  __lkrillionSchedulerRunning?: boolean;
};

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Check every hour

function getEstParts(now = new Date()) {
  // EST is UTC-5 year-round per "12 AM EST"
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

/**
 * Returns the most recent Friday date (YYYY-MM-DD in EST) at or before `now`.
 */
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

    // Check how many upcoming dives exist from todayEst onward
    const upcoming = await db
      .select({ date: dailyDives.date, dayNumber: dailyDives.dayNumber })
      .from(dailyDives)
      .where(gte(dailyDives.date, todayEst))
      .all();

    const lastRunRow = await db
      .select()
      .from(schedulerState)
      .where(eq(schedulerState.key, "last_friday_week_date"))
      .get();

    const needsCatchUp = upcoming.length === 0;
    const needsFridayRun =
      lastRunRow?.value !== mostRecentFriday && upcoming.length < 7;

    if (!needsCatchUp && !needsFridayRun) {
      return;
    }

    const latestDive = await db
      .select()
      .from(dailyDives)
      .orderBy(desc(dailyDives.date))
      .limit(1)
      .get();

    const startDate =
      !latestDive || latestDive.date < todayEst
        ? todayEst
        : addDays(latestDive.date, 1);
    const startDayNumber = latestDive ? latestDive.dayNumber + 1 : 128;

    console.log(
      `[LKrillion Scheduler] Generating 7 daily dives starting ${startDate} (Dive #${startDayNumber})...`
    );

    const created = await generateDailyWeek(startDate, startDayNumber, 7);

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
      `[LKrillion Scheduler] Successfully generated ${created} daily dives.`
    );
  } catch (err) {
    console.error("[LKrillion Scheduler] Error during auto-generation:", err);
  } finally {
    globalForScheduler.__lkrillionSchedulerRunning = false;
  }
}

export function startWeeklyScheduler() {
  if (globalForScheduler.__lkrillionSchedulerStarted) return;
  globalForScheduler.__lkrillionSchedulerStarted = true;

  // Run startup catch-up check after 5s so DB & server are ready
  setTimeout(() => {
    void runScheduledCheck();
  }, 5000);

  // Check every hour for Friday 12:00 AM EST rollover
  const timer = setInterval(() => {
    void runScheduledCheck();
  }, CHECK_INTERVAL_MS);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}
