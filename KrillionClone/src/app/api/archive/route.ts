import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("archive_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      {
        requiresAuth: true,
        error: "Sign in with Google to explore the Archive vault.",
      },
      { status: 401 }
    );
  }

  const dives = await db
    .select()
    .from(dailyDives)
    .orderBy(desc(dailyDives.date));

  const sessions = await db
    .select()
    .from(diveSessions)
    .where(eq(diveSessions.playerId, authUser.userId));

  const sessionByDate = new Map(sessions.map((s) => [s.date, s]));

  const items = dives.map((d) => {
    const sess = sessionByDate.get(d.date);
    return {
      date: d.date,
      dayNumber: d.dayNumber,
      status: sess?.status ?? "unplayed",
      score: sess?.totalScore ?? 0,
      depth: (sess?.totalScore ?? 0) * GAME_CONFIG.DEPTH_METERS_PER_POINT,
    };
  });

  return NextResponse.json({ dives: items });
}
