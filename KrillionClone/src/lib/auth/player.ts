import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "./auth";

const COOKIE_NAME = "krillion_player";
const DEV_FALLBACK_SECRET = "krillion-local-dev-secret-change-in-prod";

function getSecret(): string {
  return process.env.PLAYER_COOKIE_SECRET ?? DEV_FALLBACK_SECRET;
}

function sign(playerId: string): string {
  return crypto
    .createHmac("sha256", getSecret())
    .update(playerId)
    .digest("hex")
    .slice(0, 24);
}

export function verifyCookieValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [playerId, sig] = parts;
  if (!playerId || !sig) return null;
  const expected = sign(playerId);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? playerId : null;
}

export async function getGuestCookiePlayerId(): Promise<string | null> {
  const store = await cookies();
  return verifyCookieValue(store.get(COOKIE_NAME)?.value);
}

/**
 * Returns the authoritative playerId:
 * - Authenticated user's immutable UUID if signed in with Google
 * - Signed guest cookie UUID otherwise
 */
export async function getPlayerId(): Promise<string | null> {
  const authUser = await getAuthenticatedUser();
  if (authUser) return authUser.userId;
  return getGuestCookiePlayerId();
}

export async function getOrCreatePlayerId(): Promise<{
  playerId: string;
  isNew: boolean;
}> {
  const authUser = await getAuthenticatedUser();
  if (authUser) return { playerId: authUser.userId, isNew: false };

  const existing = await getGuestCookiePlayerId();
  if (existing) return { playerId: existing, isNew: false };

  const playerId = crypto.randomUUID();
  return { playerId, isNew: true };
}

export function buildPlayerCookie(playerId: string) {
  return {
    name: COOKIE_NAME,
    value: `${playerId}.${sign(playerId)}`,
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  };
}
