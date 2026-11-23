import { NextResponse } from "next/server";
import { asc, count, desc, eq, inArray } from "drizzle-orm";
import crypto from "crypto";
import { db } from "@/lib/db";
import { archivedGames } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { GAME_CONFIG } from "@/lib/game/constants";
import { PackedResultPayload } from "@/lib/game/result-codec";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

const MAX_ARCHIVED_GAMES = 100;
const DEFAULT_ARCHIVE_PAGE_SIZE = 10;
const MAX_ARCHIVE_PAGE_SIZE = 50;

function parsePositiveInt(raw: string | null, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("saved_archive_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json({ error: messages.api.signInRequired }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedPage = parsePositiveInt(searchParams.get("page"), 1);
  const limit = Math.min(
    parsePositiveInt(searchParams.get("limit"), DEFAULT_ARCHIVE_PAGE_SIZE),
    MAX_ARCHIVE_PAGE_SIZE
  );

  const countRows = await db
    .select({ total: count() })
    .from(archivedGames)
    .where(eq(archivedGames.userId, user.userId));
  const total = countRows[0]?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * limit;

  const rows = await db
    .select()
    .from(archivedGames)
    .where(eq(archivedGames.userId, user.userId))
    .orderBy(desc(archivedGames.savedAt))
    .limit(limit)
    .offset(offset);

  return NextResponse.json({
    games: rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      titleLabel: r.titleLabel,
      diveDate: r.diveDate,
      totalScore: r.totalScore,
      depth: r.totalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT,
      payload: JSON.parse(r.payloadJson) as PackedResultPayload,
      savedAt: r.savedAt,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      maxSaved: MAX_ARCHIVED_GAMES,
    },
  });
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const user = await getAuthenticatedUser();
  if (!user) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.signInToArchive },
      { status: 401 }
    );
  }

  const rl = await checkRateLimit("saved_archive_post", `${ip}:${user.userId}`, {
    limit: 20,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const body = (await req.json()) as {
    payload?: PackedResultPayload;
  };
  if (!body.payload || !Array.isArray(body.payload.rounds)) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      { error: messages.api.invalidGamePayload },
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
    .orderBy(asc(archivedGames.savedAt));

  if (existing.length >= MAX_ARCHIVED_GAMES) {
    const toRemoveCount = existing.length - MAX_ARCHIVED_GAMES + 1;
    const oldestIds = existing.slice(0, toRemoveCount).map((r) => r.id);
    if (oldestIds.length > 0) {
      await db
        .delete(archivedGames)
        .where(inArray(archivedGames.id, oldestIds));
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
    });

  return NextResponse.json({
    saved: true,
    id,
    totalSaved: Math.min(existing.length + 1, MAX_ARCHIVED_GAMES),
    maxSaved: MAX_ARCHIVED_GAMES,
  });
}
