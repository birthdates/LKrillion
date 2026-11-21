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
} from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/constants";
import { buildPlayerCookie, getOrCreatePlayerId } from "@/lib/player";
import {
  MAX_UNLIMITED_POOL,
  generateUnlimitedBatch,
} from "@/lib/gemini-generator";

const MAX_USER_HISTORY = 1000;

export async function POST(req: Request) {
  const { playerId, isNew } = await getOrCreatePlayerId();
  let forceNew = false;
  try {
    const body = (await req.json()) as { forceNew?: boolean };
    forceNew = Boolean(body?.forceNew);
  } catch {
    // optional body
  }

  // 1. Resume active unlimited session if one exists (refresh-safe)
  if (!forceNew) {
    const active = await db
      .select()
      .from(unlimitedSessions)
      .where(
        and(
          eq(unlimitedSessions.playerId, playerId),
          eq(unlimitedSessions.status, "active")
        )
      )
      .get();

    if (active) {
      const gamePrompts = await db
        .select({
          id: unlimitedPrompts.id,
          roundIndex: unlimitedPrompts.roundIndex,
          text: unlimitedPrompts.text,
        })
        .from(unlimitedPrompts)
        .where(eq(unlimitedPrompts.gameId, active.gameId))
        .orderBy(asc(unlimitedPrompts.roundIndex))
        .all();

      const results = await db
        .select()
        .from(unlimitedResults)
        .where(eq(unlimitedResults.runId, active.runId))
        .orderBy(asc(unlimitedResults.roundIndex))
        .all();

      const res = NextResponse.json({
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
      if (isNew) res.cookies.set(buildPlayerCookie(playerId));
      return res;
    }
  }

  // 2. Find games the user hasn't seen in their last 1,000 unlimited games
  const seenRows = await db
    .select({ gameId: userUnlimitedHistory.gameId })
    .from(userUnlimitedHistory)
    .where(eq(userUnlimitedHistory.playerId, playerId))
    .all();
  const seenIds = seenRows.map((r) => r.gameId);

  let chosenGame =
    seenIds.length > 0
      ? await db
          .select()
          .from(unlimitedGames)
          .where(notInArray(unlimitedGames.id, seenIds))
          .orderBy(sql`RANDOM()`)
          .limit(1)
          .get()
      : await db
          .select()
          .from(unlimitedGames)
          .orderBy(sql`RANDOM()`)
          .limit(1)
          .get();

  // 3. If user exhausted unseen games, generate 10 more into the global pool (up to 50,000)
  if (!chosenGame) {
    const poolCountRow = await db
      .select({ total: count() })
      .from(unlimitedGames)
      .get();
    const poolCount = poolCountRow?.total ?? 0;

    if (poolCount < MAX_UNLIMITED_POOL && process.env.GEMINI_API_KEY?.trim()) {
      try {
        await generateUnlimitedBatch(10);
        chosenGame =
          seenIds.length > 0
            ? await db
                .select()
                .from(unlimitedGames)
                .where(notInArray(unlimitedGames.id, seenIds))
                .orderBy(sql`RANDOM()`)
                .limit(1)
                .get()
            : await db
                .select()
                .from(unlimitedGames)
                .orderBy(sql`RANDOM()`)
                .limit(1)
                .get();
      } catch (err) {
        console.error("[Unlimited] Failed to generate batch:", err);
      }
    }
  }

  // 4. Fallback if pool is at 50k cap or no API key is set: pick oldest played / random
  if (!chosenGame) {
    chosenGame = await db
      .select()
      .from(unlimitedGames)
      .orderBy(sql`RANDOM()`)
      .limit(1)
      .get();
  }

  if (!chosenGame) {
    return NextResponse.json(
      {
        error:
          "No Unlimited games in the pool yet. Add GEMINI_API_KEY to .env.local to auto-generate batches of 10.",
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
    .orderBy(asc(userUnlimitedHistory.playedAt))
    .all();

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
    now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;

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
    .orderBy(asc(unlimitedPrompts.roundIndex))
    .all();

  const res = NextResponse.json({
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

  if (isNew) res.cookies.set(buildPlayerCookie(playerId));
  return res;
}
