import { NextResponse } from "next/server";
import { getActiveDive } from "@/lib/game/dive-engine";
import {
  formatDurationHms,
  formatIsoDate,
  getNextDailyResetMs,
  MS_PER_SECOND,
} from "@/lib/time";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  const dive = await getActiveDive();

  // 12:00 AM EST corresponds to 05:00:00.000Z UTC
  const nextResetMs = dive?.resetsAt
    ? new Date(dive.resetsAt).getTime()
    : getNextDailyResetMs(now);

  const msRemaining = Math.max(0, nextResetMs - now.getTime());
  const secondsRemaining = Math.floor(msRemaining / MS_PER_SECOND);
  const formatted = formatDurationHms(msRemaining);

  return NextResponse.json({
    currentDate: dive?.date ?? formatIsoDate(now),
    dayNumber: dive?.dayNumber ?? 128,
    resetsAt: new Date(nextResetMs).toISOString(),
    secondsRemaining,
    formatted,
  });
}
