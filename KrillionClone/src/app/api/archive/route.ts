import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/constants";
import { buildPlayerCookie, getOrCreatePlayerId } from "@/lib/player";

export async function GET() {
  const { playerId, isNew } = await getOrCreatePlayerId();

  const dives = await db
    .select()
    .from(dailyDives)
    .orderBy(desc(dailyDives.date))
    .all();

  const sessions = await db
    .select()
    .from(diveSessions)
    .where(eq(diveSessions.playerId, playerId))
    .all();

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

  const res = NextResponse.json({ dives: items });
  if (isNew) {
    res.cookies.set(buildPlayerCookie(playerId));
  }
  return res;
}
