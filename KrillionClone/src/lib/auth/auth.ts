import crypto from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  authSessions,
  diveSessions,
  unlimitedSessions,
  userUnlimitedHistory,
  users,
} from "@/lib/db/schema";

export const AUTH_COOKIE_NAME = "lkrillion_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
const DEV_FALLBACK_SECRET = "krillion-local-dev-secret-change-in-prod";

export function getCookieSigningSecret(): string {
  const secret = process.env.PLAYER_COOKIE_SECRET?.trim();
  if (secret) return secret;
  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    throw new Error(
      "PLAYER_COOKIE_SECRET environment variable must be set in production."
    );
  }
  return DEV_FALLBACK_SECRET;
}

function signSession(sessionId: string): string {
  return crypto
    .createHmac("sha256", getCookieSigningSecret())
    .update(sessionId)
    .digest("hex")
    .slice(0, 24);
}

export function verifySessionToken(raw: string | undefined): string | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [sessionId, sig] = parts;
  if (!sessionId || !sig) return null;
  const expected = signSession(sessionId);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? sessionId : null;
}

export function buildAuthCookie(sessionId: string) {
  return {
    name: AUTH_COOKIE_NAME,
    value: `${sessionId}.${signSession(sessionId)}`,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function getAuthenticatedUser() {
  const store = await cookies();
  const sessionId = verifySessionToken(store.get(AUTH_COOKIE_NAME)?.value);
  if (!sessionId) return null;

  const now = Date.now();
  const rows = await db
    .select({
      sessionId: authSessions.sessionId,
      userId: users.id,
      email: users.email,
      name: users.name,
      displayName: users.displayName,
      displayNameUpdatedAt: users.displayNameUpdatedAt,
      activeCallsign: users.activeCallsign,
      avatarUrl: users.avatarUrl,
      createdAt: users.createdAt,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(
      and(
        eq(authSessions.sessionId, sessionId),
        gt(authSessions.expiresAt, now)
      )
    )
    .limit(1);

  return rows[0] ?? null;
}

/**
 * Upserts user by email (preserving their immutable unique user.id),
 * invalidates ALL prior sessions for that user (single active session per email),
 * and creates a fresh session.
 */
export async function createSingleSessionForEmail(profile: {
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
}) {
  const now = Date.now();
  const email = profile.email.toLowerCase().trim();

  const existingUsers = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  let user = existingUsers[0];

  if (!user) {
    const id = crypto.randomUUID();
    const [created] = await db
      .insert(users)
      .values({
        id,
        email,
        name: profile.name ?? null,
        avatarUrl: profile.avatarUrl ?? null,
        createdAt: now,
      })
      .returning();
    user = created;
  } else {
    const [updated] = await db
      .update(users)
      .set({
        name: profile.name ?? user.name,
        avatarUrl: profile.avatarUrl ?? user.avatarUrl,
      })
      .where(eq(users.id, user.id))
      .returning();
    if (updated) {
      user = updated;
    }
  }

  if (!user) throw new Error("Failed to upsert user");

  // Single-session enforcement: sign out all other devices for this email
  await db.delete(authSessions).where(eq(authSessions.userId, user.id));

  const sessionId = crypto.randomUUID();
  await db.insert(authSessions).values({
    sessionId,
    userId: user.id,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });

  return { user, sessionId };
}

export async function invalidateSession(sessionId: string) {
  await db.delete(authSessions).where(eq(authSessions.sessionId, sessionId));
}

export async function migrateGuestDataToUser(
  guestPlayerId: string,
  userId: string
) {
  if (!guestPlayerId || guestPlayerId === userId) return;

  // Move daily dive sessions that don't conflict with user's existing dates
  const guestDives = await db
    .select()
    .from(diveSessions)
    .where(eq(diveSessions.playerId, guestPlayerId));

  for (const gd of guestDives) {
    const conflict = await db
      .select({ runId: diveSessions.runId })
      .from(diveSessions)
      .where(
        and(
          eq(diveSessions.playerId, userId),
          eq(diveSessions.date, gd.date)
        )
      )
      .limit(1);

    if (conflict.length === 0) {
      await db
        .update(diveSessions)
        .set({ playerId: userId })
        .where(eq(diveSessions.runId, gd.runId));
    }
  }

  // Move unlimited sessions
  await db
    .update(unlimitedSessions)
    .set({ playerId: userId })
    .where(eq(unlimitedSessions.playerId, guestPlayerId));

  // Move unlimited history entries (ignoring duplicates)
  const guestHist = await db
    .select()
    .from(userUnlimitedHistory)
    .where(eq(userUnlimitedHistory.playerId, guestPlayerId));

  for (const gh of guestHist) {
    await db
      .insert(userUnlimitedHistory)
      .values({
        playerId: userId,
        gameId: gh.gameId,
        playedAt: gh.playedAt,
      })
      .onConflictDoNothing();
  }
}
