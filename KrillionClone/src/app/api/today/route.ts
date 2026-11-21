import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { buildPlayerCookie, getOrCreatePlayerId } from "@/lib/player";
import {
  getActiveDive,
  getDivePrompts,
  syncSessionState,
} from "@/lib/dive-engine";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const requestedDate = searchParams.get("date") ?? undefined;

  const authUser = await getAuthenticatedUser();
  const { playerId, isNew } = await getOrCreatePlayerId();
  const dive = await getActiveDive(requestedDate);

  if (!dive) {
    return NextResponse.json(
      { error: "No daily dives seeded yet. Run `npm run seed`." },
      { status: 404 }
    );
  }

  const divePrompts = await getDivePrompts(dive.date);
  const synced = await syncSessionState(playerId, dive.date);

  const res = NextResponse.json({
    isLoggedIn: Boolean(authUser),
    date: dive.date,
    dayNumber: dive.dayNumber,
    resetsAt: dive.resetsAt,
    prompts: divePrompts.map((p) => ({
      id: p.id,
      roundIndex: p.roundIndex,
      text: p.text,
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
