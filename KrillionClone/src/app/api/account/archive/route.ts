import { NextResponse } from "next/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import crypto from "crypto";
import { db } from "@/lib/db";
import { archivedGames } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { PackedResultPayload } from "@/lib/result-codec";

const MAX_ARCHIVED_GAMES = 100;

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const rows = await db
    .select()
    .from(archivedGames)
    .where(eq(archivedGames.userId, user.userId))
    .orderBy(desc(archivedGames.savedAt))
    .limit(MAX_ARCHIVED_GAMES)
    .all();

  return NextResponse.json({
    games: rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      titleLabel: r.titleLabel,
      diveDate: r.diveDate,
      totalScore: r.totalScore,
      payload: JSON.parse(r.payloadJson) as PackedResultPayload,
      savedAt: r.savedAt,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in with Google to save games to your archive." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as {
    payload?: PackedResultPayload;
  };
  if (!body.payload || !Array.isArray(body.payload.rounds)) {
    return NextResponse.json(
      { error: "Invalid game payload." },
      { status: 400 }
    );
  }

  const payload = body.payload;
  const payloadJson = JSON.stringify(payload);
  const now = Date.now();

  // Check if user already has 100 or more saved games -> pop the oldest
  const existing = await db
    .select({ id: archivedGames.id, savedAt: archivedGames.savedAt })
    .from(archivedGames)
    .where(eq(archivedGames.userId, user.userId))
    .orderBy(asc(archivedGames.savedAt))
    .all();

  if (existing.length >= MAX_ARCHIVED_GAMES) {
    const toRemoveCount = existing.length - MAX_ARCHIVED_GAMES + 1;
    const oldestIds = existing.slice(0, toRemoveCount).map((r) => r.id);
    if (oldestIds.length > 0) {
      await db
        .delete(archivedGames)
        .where(inArray(archivedGames.id, oldestIds))
        .run();
    }
  }

  const id = crypto.randomUUID();
  await db
    .insert(archivedGames)
    .values({
      id,
      userId: user.userId,
      mode: payload.mode,
      titleLabel: payload.titleLabel,
      diveDate: payload.diveDate ?? null,
      totalScore: payload.totalScore,
      payloadJson,
      savedAt: now,
    })
    .run();

  return NextResponse.json({
    saved: true,
    id,
    totalSaved: Math.min(existing.length + 1, MAX_ARCHIVED_GAMES),
    maxSaved: MAX_ARCHIVED_GAMES,
  });
}
