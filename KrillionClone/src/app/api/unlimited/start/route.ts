import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, asc, count, eq, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  unlimitedGames,
  unlimitedPrompts,
  unlimitedResults,
  unlimitedSessions,
  userUnlimitedHistory,
  users,
} from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import {
  MAX_UNLIMITED_POOL,
  generateUnlimitedBatch,
} from "@/lib/ai/gemini-generator";
import { pruneExpiredUnlimitedGames } from "@/lib/game/unlimited-pool";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

const MAX_USER_HISTORY = 1000;

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.signInToPlayUnlimited },
      { status: 401 }
    );
  }

  const playerId = authUser.userId;

  // Rate limit: 6 starts per minute per user (3x auto-jail)
  const rl = await checkRateLimit("unlimited_start", `${ip}:${playerId}`, {
    limit: 6,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const userRows = await db
    .select({
      displayName: users.displayName,
      activeCallsign: users.activeCallsign,
    })
    .from(users)
    .where(eq(users.id, playerId))
    .limit(1);
  const userRecord = userRows[0];

  let forceNew = false;
  try {
    const body = (await req.json()) as { forceNew?: boolean };
    forceNew = Boolean(body?.forceNew);
  } catch {
    // optional body
  }

  // Prune expired (> 3 months old) pooled games while preserving user history/sessions
  await pruneExpiredUnlimitedGames().catch(() => {});

  // 1. Resume active unlimited session if one exists (refresh-safe)
  if (!forceNew) {
    const activeRows = await db
      .select()
      .from(unlimitedSessions)
      .where(
        and(
          eq(unlimitedSessions.playerId, playerId),
          eq(unlimitedSessions.status, "active")
        )
      )
      .limit(1);

    const active = activeRows[0];

    if (active) {
      const gamePrompts = await db
        .select({
          id: unlimitedPrompts.id,
          roundIndex: unlimitedPrompts.roundIndex,
          text: unlimitedPrompts.text,
        })
        .from(unlimitedPrompts)
        .where(eq(unlimitedPrompts.gameId, active.gameId))
        .orderBy(asc(unlimitedPrompts.roundIndex));

      if (gamePrompts.length > 0) {
        const results = await db
          .select()
          .from(unlimitedResults)
          .where(eq(unlimitedResults.runId, active.runId))
          .orderBy(asc(unlimitedResults.roundIndex));

        return NextResponse.json({
          displayName: userRecord?.displayName ?? null,
          activeCallsign: userRecord?.activeCallsign ?? null,
          runId: active.runId,
          gameId: active.gameId,
          prompts: gamePrompts,
          session: {
            runId: active.runId,
            status: active.status,
            currentRound: active.currentRound,
            roundExpiresAt: active.roundExpiresAt,
            totalScore: active.totalScore,
            results,
          },
        });
      }
    }
  }

  // 2. Find games the user hasn't seen in their last 1,000 unlimited games
  const seenRows = await db
    .select({ gameId: userUnlimitedHistory.gameId })
    .from(userUnlimitedHistory)
    .where(eq(userUnlimitedHistory.playerId, playerId));
  const seenIds = seenRows.map((r) => r.gameId);

  const unseenCandidates =
    seenIds.length > 0
      ? await db
          .select()
          .from(unlimitedGames)
          .where(notInArray(unlimitedGames.id, seenIds))
          .orderBy(sql`RANDOM()`)
          .limit(3)
      : await db
          .select()
          .from(unlimitedGames)
          .orderBy(sql`RANDOM()`)
          .limit(3);

  let chosenGame: { id: string; createdAt: number } | undefined =
    unseenCandidates[0];

  // Low-pool background refill: if unseen games drop below 3, top up 10 in background
  if (
    unseenCandidates.length > 0 &&
    unseenCandidates.length < 3 &&
    process.env.GEMINI_API_KEY?.trim()
  ) {
    const poolCountRows = await db
      .select({ total: count() })
      .from(unlimitedGames);
    const poolCountRow = poolCountRows[0];
    if ((poolCountRow?.total ?? 0) < MAX_UNLIMITED_POOL) {
      void generateUnlimitedBatch(10).catch((err) =>
        console.error("[Unlimited] Background refill failed:", err)
      );
    }
  }

  // 3. If user exhausted unseen games, generate 10 more into the global pool (up to 50,000)
  if (!chosenGame) {
    const poolCountRows = await db
      .select({ total: count() })
      .from(unlimitedGames);
    const poolCountRow = poolCountRows[0];
    const poolCount = poolCountRow?.total ?? 0;

    if (poolCount < MAX_UNLIMITED_POOL && process.env.GEMINI_API_KEY?.trim()) {
      try {
        await generateUnlimitedBatch(10);
        const refilled =
          seenIds.length > 0
            ? await db
                .select()
                .from(unlimitedGames)
                .where(notInArray(unlimitedGames.id, seenIds))
                .orderBy(sql`RANDOM()`)
                .limit(1)
            : await db
                .select()
                .from(unlimitedGames)
                .orderBy(sql`RANDOM()`)
                .limit(1);
        chosenGame = refilled[0];
      } catch (err) {
        console.error("[Unlimited] Failed to generate batch:", err);
      }
    }
  }

  // 4. Fallback if pool is at 50k cap or no API key is set: pick random
  if (!chosenGame) {
    const randomPick = await db
      .select()
      .from(unlimitedGames)
      .orderBy(sql`RANDOM()`)
      .limit(1);
    chosenGame = randomPick[0];
  }

  if (!chosenGame) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      {
        error: messages.api.unlimitedNoPool,
      },
      { status: 503 }
    );
  }

  const now = Date.now();

  // 5. Record in user_unlimited_history and enforce 1,000-game rolling cap
  await db
    .insert(userUnlimitedHistory)
    .values({
      playerId,
      gameId: chosenGame.id,
      playedAt: now,
    })
    .onConflictDoUpdate({
      target: [userUnlimitedHistory.playerId, userUnlimitedHistory.gameId],
      set: { playedAt: now },
    });

  const allHistory = await db
    .select({ id: userUnlimitedHistory.id })
    .from(userUnlimitedHistory)
    .where(eq(userUnlimitedHistory.playerId, playerId))
    .orderBy(asc(userUnlimitedHistory.playedAt));

  if (allHistory.length > MAX_USER_HISTORY) {
    const overflow = allHistory.length - MAX_USER_HISTORY;
    for (let i = 0; i < overflow; i++) {
      await db
        .delete(userUnlimitedHistory)
        .where(eq(userUnlimitedHistory.id, allHistory[i].id));
    }
  }

  // 6. Start authoritative unlimited session
  const runId = crypto.randomUUID();
  const roundExpiresAt =
    now +
    GAME_CONFIG.INITIAL_DESCENT_COUNTDOWN_MS +
    GAME_CONFIG.PROMPT_DURATION_MS;

  await db.insert(unlimitedSessions).values({
    runId,
    playerId,
    gameId: chosenGame.id,
    status: "active",
    currentRound: 0,
    roundStartedAt: now,
    roundExpiresAt,
    totalScore: 0,
    startedAt: now,
    completedAt: null,
  });

  const gamePrompts = await db
    .select({
      id: unlimitedPrompts.id,
      roundIndex: unlimitedPrompts.roundIndex,
      text: unlimitedPrompts.text,
    })
    .from(unlimitedPrompts)
    .where(eq(unlimitedPrompts.gameId, chosenGame.id))
    .orderBy(asc(unlimitedPrompts.roundIndex));

  return NextResponse.json({
    displayName: userRecord?.displayName ?? null,
    activeCallsign: userRecord?.activeCallsign ?? null,
    runId,
    gameId: chosenGame.id,
    prompts: gamePrompts,
    session: {
      runId,
      status: "active",
      currentRound: 0,
      roundExpiresAt,
      totalScore: 0,
      results: [],
    },
  });
}
