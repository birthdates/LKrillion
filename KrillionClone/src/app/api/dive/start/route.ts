import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import {
  buildPlayerCookie,
  getOrCreatePlayerId,
} from "@/lib/auth/player";
import {
  getActiveDive,
  getDivePrompts,
  prewarmPromptAnswers,
  syncSessionState,
} from "@/lib/game/dive-engine";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const { playerId, isNew } = await getOrCreatePlayerId();

  // Rate limit: max 6 dive starts per minute per IP
  const rl = await checkRateLimit("dive_start", `${ip}:${playerId}`, {
    limit: 6,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  let requestedDate: string | undefined;
  try {
    const body = (await req.json()) as { date?: string };
    requestedDate = body?.date;
  } catch {
    // optional body
  }

  const dive = await getActiveDive(requestedDate);
  if (!dive) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.noDailyDiveFound },
      { status: 404 }
    );
  }

  const existing = await syncSessionState(playerId, dive.date);
  if (existing) {
    if (existing.prompts.length > 0) {
      void prewarmPromptAnswers(existing.prompts.map((p) => p.id));
    }
    const res = NextResponse.json({
      runId: existing.session.runId,
      date: dive.date,
      status: existing.session.status,
      currentRound: existing.session.currentRound,
      roundExpiresAt: existing.session.roundExpiresAt,
      totalScore: existing.session.totalScore,
      results: existing.results,
    });
    if (isNew) res.cookies.set(buildPlayerCookie(playerId));
    return res;
  }

  const divePrompts = await getDivePrompts(dive.date);
  if (divePrompts.length === 0) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.diveHasNoPrompts },
      { status: 400 }
    );
  }
  void prewarmPromptAnswers(divePrompts.map((p) => p.id));

  const now = Date.now();
  const runId = crypto.randomUUID();
  const roundExpiresAt =
    now +
    GAME_CONFIG.INITIAL_DESCENT_COUNTDOWN_MS +
    GAME_CONFIG.PROMPT_DURATION_MS;

  await db.insert(diveSessions).values({
    runId,
    playerId,
    date: dive.date,
    status: "active",
    currentRound: 0,
    roundStartedAt: now,
    roundExpiresAt,
    totalScore: 0,
    completedAt: null,
  });

  const res = NextResponse.json({
    runId,
    date: dive.date,
    status: "active",
    currentRound: 0,
    roundExpiresAt,
    totalScore: 0,
    results: [],
  });

  if (isNew) res.cookies.set(buildPlayerCookie(playerId));
  return res;
}
