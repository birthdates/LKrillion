import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { diveSessions } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { getOrCreatePlayerId } from "@/lib/auth/player";
import { getActiveDive } from "@/lib/game/dive-engine";
import { GAME_CONFIG } from "@/lib/game/constants";

export async function POST() {
  const { playerId } = await getOrCreatePlayerId();
  const dive = await getActiveDive();
  if (!dive) {
    return NextResponse.json({ error: "No active dive" }, { status: 404 });
  }

  const now = Date.now();
  const nextRoundExpiresAt =
    now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;

  await db
    .update(diveSessions)
    .set({
      roundStartedAt: now + GAME_CONFIG.DESCENT_COUNTDOWN_MS,
      roundExpiresAt: nextRoundExpiresAt,
    })
    .where(
      and(
        eq(diveSessions.playerId, playerId),
        eq(diveSessions.date, dive.date),
        eq(diveSessions.status, "active")
      )
    );

  return NextResponse.json({
    ok: true,
    roundExpiresAt: nextRoundExpiresAt,
  });
}
