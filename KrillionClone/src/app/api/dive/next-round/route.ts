import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { diveSessions } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { getOrCreatePlayerId } from "@/lib/auth/player";
import { getActiveDive } from "@/lib/game/dive-engine";
import { GAME_CONFIG } from "@/lib/game/constants";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST() {
  const [{ playerId }, dive, { messages }] = await Promise.all([
    getOrCreatePlayerId(),
    getActiveDive(),
    resolveServerI18n(),
  ]);
  if (!dive) {
    return NextResponse.json({ error: messages.api.noActiveDive }, { status: 404 });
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
