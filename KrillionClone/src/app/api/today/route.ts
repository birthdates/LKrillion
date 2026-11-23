import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { buildPlayerCookie, getGuestCookiePlayerId } from "@/lib/auth/player";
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

  const [authUser, guestId, dive] = await Promise.all([
    getAuthenticatedUser(),
    getGuestCookiePlayerId(),
    getActiveDive(requestedDate),
  ]);

  if (!dive) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.noDailyDivesSeeded },
      { status: 404 }
    );
  }

  const isNew = !authUser && !guestId;
  const playerId = authUser?.userId ?? guestId ?? crypto.randomUUID();

  const [divePrompts, synced] = await Promise.all([
    getDivePrompts(dive.date),
    syncSessionState(playerId, dive.date),
  ]);
  void prewarmPromptAnswers(divePrompts.map((p) => p.id));

  const res = NextResponse.json({
    isLoggedIn: Boolean(authUser),
    displayName: authUser?.displayName ?? null,
    activeCallsign: authUser?.activeCallsign ?? null,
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
