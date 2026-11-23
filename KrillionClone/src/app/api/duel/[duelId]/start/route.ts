import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { duels } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getDivePrompts } from "@/lib/game/dive-engine";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ duelId: string }> }
) {
  const { messages } = await resolveServerI18n();
  const { duelId } = await params;
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: messages.api.signInToAcceptDuel },
      { status: 401 }
    );
  }

  const userId = authUser.userId;

  const duelRows = await db
    .select()
    .from(duels)
    .where(eq(duels.id, duelId))
    .limit(1);

  const duel = duelRows[0];
  if (!duel) {
    return NextResponse.json({ error: messages.api.duelNotFound }, { status: 404 });
  }

  if (duel.challengerId === userId) {
    return NextResponse.json(
      { error: messages.api.cannotDuelSelf },
      { status: 400 }
    );
  }

  const now = Date.now();
  if (now > duel.expiresAt || duel.status === "expired") {
    return NextResponse.json(
      { error: messages.api.duelExpired },
      { status: 410 }
    );
  }

  if (duel.status === "completed") {
    return NextResponse.json(
      { error: messages.api.duelAlreadyCompleted },
      { status: 409 }
    );
  }

  if (duel.opponentId && duel.opponentId !== userId) {
    return NextResponse.json(
      { error: messages.api.duelAlreadyAccepted },
      { status: 409 }
    );
  }

  const opponentRunId = `duel_run_${crypto.randomBytes(6).toString("hex")}`;

  await db
    .update(duels)
    .set({
      opponentId: userId,
      opponentRunId,
      status: "active",
    })
    .where(eq(duels.id, duelId));

  const divePrompts = await getDivePrompts(duel.date);

  return NextResponse.json({
    duelId,
    runId: opponentRunId,
    currentRound: 0,
    prompts: divePrompts,
  });
}
