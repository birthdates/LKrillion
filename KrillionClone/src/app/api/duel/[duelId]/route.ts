import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  duelRoundSnapshots,
  duels,
  users,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getDivePrompts } from "@/lib/game/dive-engine";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ duelId: string }> }
) {
  const { duelId } = await params;
  if (!duelId) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  const duelRows = await db
    .select()
    .from(duels)
    .where(eq(duels.id, duelId))
    .limit(1);

  const duel = duelRows[0];
  if (!duel) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json({ error: messages.api.duelNotFound }, { status: 404 });
  }

  const now = Date.now();
  const isExpired = duel.status === "pending" && now > duel.expiresAt;

  // If expired, update status
  if (isExpired && duel.status === "pending") {
    await db
      .update(duels)
      .set({ status: "expired" })
      .where(eq(duels.id, duelId));
    duel.status = "expired";
  }

  const authUser = await getAuthenticatedUser();
  const currentUserId = authUser?.userId ?? null;

  // Fetch challenger info
  const challengerRows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(eq(users.id, duel.challengerId))
    .limit(1);

  const challenger = challengerRows[0];

  // Fetch opponent info if exists
  let opponent: { id: string; displayName: string | null; avatarUrl: string | null } | null = null;
  if (duel.opponentId) {
    const oppRows = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, duel.opponentId))
      .limit(1);
    opponent = oppRows[0] ?? null;
  }

  // Fetch daily dive prompts for that date
  const divePrompts = await getDivePrompts(duel.date);

  // Fetch challenger snapshots
  const snapshots = await db
    .select()
    .from(duelRoundSnapshots)
    .where(
      and(
        eq(duelRoundSnapshots.duelId, duelId),
        eq(duelRoundSnapshots.playerId, duel.challengerId)
      )
    )
    .orderBy(duelRoundSnapshots.roundIndex);

  const isCompleted = duel.status === "completed";

  // Sanitize challenger snapshots so answers are masked during active play
  const sanitizedChallengerSnapshots = snapshots.map((s) => ({
    roundIndex: s.roundIndex,
    promptId: s.promptId,
    score: s.score,
    depthMeters: s.depthMeters,
    tier: s.tier,
    // Reveal canonical only if duel is completed or viewed by the challenger
    matchedCanonical:
      isCompleted || currentUserId === duel.challengerId
        ? s.matchedCanonical ?? s.submittedAnswer
        : null,
  }));

  // Fetch opponent snapshots if completed
  let opponentSnapshots: (typeof sanitizedChallengerSnapshots) = [];
  if (duel.opponentId && isCompleted) {
    const oppSnapshots = await db
      .select()
      .from(duelRoundSnapshots)
      .where(
        and(
          eq(duelRoundSnapshots.duelId, duelId),
          eq(duelRoundSnapshots.playerId, duel.opponentId)
        )
      )
      .orderBy(duelRoundSnapshots.roundIndex);

    opponentSnapshots = oppSnapshots.map((s) => ({
      roundIndex: s.roundIndex,
      promptId: s.promptId,
      score: s.score,
      depthMeters: s.depthMeters,
      tier: s.tier,
      matchedCanonical: s.matchedCanonical ?? s.submittedAnswer,
    }));
  }

  return NextResponse.json({
    duel: {
      id: duel.id,
      date: duel.date,
      status: duel.status,
      challengerId: duel.challengerId,
      challengerName: challenger?.displayName ?? "Anonymous Diver",
      challengerAvatar: challenger?.avatarUrl ?? null,
      challengerScore: duel.challengerScore,
      challengerDepth: duel.challengerDepth,
      opponentId: duel.opponentId,
      opponentName: opponent?.displayName ?? null,
      opponentAvatar: opponent?.avatarUrl ?? null,
      opponentScore: duel.opponentScore,
      opponentDepth: duel.opponentDepth,
      winnerId: duel.winnerId,
      expiresAt: duel.expiresAt,
      createdAt: duel.createdAt,
      completedAt: duel.completedAt,
      isExpired,
    },
    isChallenger: currentUserId === duel.challengerId,
    isOpponent: currentUserId === duel.opponentId,
    isLoggedIn: Boolean(authUser),
    currentUserId,
    prompts: divePrompts,
    challengerSnapshots: sanitizedChallengerSnapshots,
    opponentSnapshots,
  });
}
