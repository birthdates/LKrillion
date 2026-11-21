import { NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { validateDisplayNameLocal } from "@/lib/auth/display-name";
import { moderateDisplayNameWithAI } from "@/lib/auth/display-name-server";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { cacheDel } from "@/lib/cache/cache";

const DISPLAY_NAME_COOLDOWN_DAYS = 30;
const DISPLAY_NAME_COOLDOWN_MS =
  DISPLAY_NAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: "Sign in with Google before setting a display name." },
      { status: 401 }
    );
  }

  const ip = getClientIp(req);
  // Rate limit: 5 display name checks per 10 minutes per user
  const rl = await checkRateLimit("display_name_change", `${ip}:${authUser.userId}`, {
    limit: 5,
    windowSec: 600,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  // Check 30-day change cooldown
  const userRows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      displayNameUpdatedAt: users.displayNameUpdatedAt,
    })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  const currentUser = userRows[0];
  const now = Date.now();

  if (currentUser?.displayNameUpdatedAt) {
    const elapsed = now - currentUser.displayNameUpdatedAt;
    if (elapsed < DISPLAY_NAME_COOLDOWN_MS) {
      const remainingMs = DISPLAY_NAME_COOLDOWN_MS - elapsed;
      const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
      const nextDate = new Date(
        currentUser.displayNameUpdatedAt + DISPLAY_NAME_COOLDOWN_MS
      ).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });

      return NextResponse.json(
        {
          error: `Display names can only be changed once every 30 days. You can change your name again in ${remainingDays} day${remainingDays === 1 ? "" : "s"} (${nextDate}).`,
          remainingDays,
          nextAllowedDate: nextDate,
        },
        { status: 429 }
      );
    }
  }

  const body = (await req.json()) as { displayName?: string };
  const raw = typeof body.displayName === "string" ? body.displayName : "";

  // 1. Server-side format, regex, & local blocklist validation
  const validation = validateDisplayNameLocal(raw);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error ?? "Invalid display name." },
      { status: 400 }
    );
  }

  // 2. Case-insensitive uniqueness check
  const conflicts = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.displayNameNormalized, validation.normalized),
        ne(users.id, authUser.userId)
      )
    )
    .limit(1);

  if (conflicts.length > 0) {
    return NextResponse.json(
      {
        error: `The display name "${validation.trimmed}" is already taken (names are case-insensitive). Please choose another.`,
      },
      { status: 409 }
    );
  }

  // 3. Server-side Gemini AI moderation
  const mod = await moderateDisplayNameWithAI(validation.trimmed);
  if (!mod.allowed) {
    return NextResponse.json({ error: mod.reason }, { status: 400 });
  }

  await db
    .update(users)
    .set({
      displayName: validation.trimmed,
      displayNameNormalized: validation.normalized,
      displayNameUpdatedAt: now,
    })
    .where(eq(users.id, authUser.userId));

  // Invalidate cached leaderboards so new display name shows up immediately
  await cacheDel("leaderboards:daily:v1");

  return NextResponse.json({
    saved: true,
    displayName: validation.trimmed,
    displayNameUpdatedAt: now,
  });
}
