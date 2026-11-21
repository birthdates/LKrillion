export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startWeeklyScheduler } = await import("./lib/cron/scheduler");
    startWeeklyScheduler();
  }
}
