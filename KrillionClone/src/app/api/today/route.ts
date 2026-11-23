import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { buildPlayerCookie, getOrCreatePlayerId } from "@/lib/auth/player";
import {
  getActiveDive,
  getDivePrompts,
  prewarmPromptAnswers,
  syncSessionState,
} from "@/lib/game/dive-engine";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("today_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const { searchParams } = new URL(req.url);
  const requestedDate = searchParams.get("date") ?? undefined;

  const authUser = await getAuthenticatedUser();
  const { playerId, isNew } = await getOrCreatePlayerId();
  const dive = await getActiveDive(requestedDate);

  if (!dive) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.noDailyDivesSeeded },
      { status: 404 }
    );
  }

  const divePrompts = await getDivePrompts(dive.date);
  void prewarmPromptAnswers(divePrompts.map((p) => p.id));
  const synced = await syncSessionState(playerId, dive.date);
  let userDisplayName: string | null = null;
  let userActiveCallsign: string | null = null;

  if (authUser) {
    const userRows = await db
      .select({
        displayName: users.displayName,
        activeCallsign: users.activeCallsign,
      })
      .from(users)
      .where(eq(users.id, authUser.userId))
      .limit(1);
    userDisplayName = userRows[0]?.displayName ?? null;
    userActiveCallsign = userRows[0]?.activeCallsign ?? null;
  }

  const res = NextResponse.json({
    isLoggedIn: Boolean(authUser),
    displayName: userDisplayName,
    activeCallsign: userActiveCallsign,
    playerId,
    date: dive.date,
    dayNumber: dive.dayNumber,
    resetsAt: dive.resetsAt,
    prompts: divePrompts.map((p) => ({
      id: p.id,
      roundIndex: p.roundIndex,
      text: p.text,
      category: p.category ?? null,
    })),
    session: synced
      ? {
          runId: synced.session.runId,
          status: synced.session.status,
          currentRound: synced.session.currentRound,
          roundExpiresAt: synced.session.roundExpiresAt,
          totalScore: synced.session.totalScore,
          results: synced.results,
        }
      : null,
  });

  if (isNew) {
    res.cookies.set(buildPlayerCookie(playerId));
  }
  return res;
}
