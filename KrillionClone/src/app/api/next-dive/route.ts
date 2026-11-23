import { NextResponse } from "next/server";
import { getActiveDive } from "@/lib/game/dive-engine";
import { GAME_CONFIG } from "@/lib/game/constants";
import { formatDurationHms } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  const dive = await getActiveDive();

  // 12:00 AM EST corresponds to 05:00:00.000Z UTC
  let nextResetMs: number;
  if (dive?.resetsAt) {
    nextResetMs = new Date(dive.resetsAt).getTime();
  } else {
    const next = new Date(now);
    if (now.getUTCHours() < GAME_CONFIG.DAILY_RESET_UTC_HOUR) {
      next.setUTCHours(GAME_CONFIG.DAILY_RESET_UTC_HOUR, 0, 0, 0);
    } else {
      next.setUTCDate(next.getUTCDate() + 1);
      next.setUTCHours(GAME_CONFIG.DAILY_RESET_UTC_HOUR, 0, 0, 0);
    }
    nextResetMs = next.getTime();
  }

  const msRemaining = Math.max(0, nextResetMs - now.getTime());
  const secondsRemaining = Math.floor(msRemaining / 1000);
  const formatted = formatDurationHms(msRemaining);

  return NextResponse.json({
    currentDate: dive?.date ?? now.toISOString().slice(0, 10),
    dayNumber: dive?.dayNumber ?? 128,
    resetsAt: new Date(nextResetMs).toISOString(),
    secondsRemaining,
    formatted,
  });
}
