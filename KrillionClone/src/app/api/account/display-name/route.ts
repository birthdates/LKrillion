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
import { resolveServerI18n } from "@/lib/i18n/server";

const DISPLAY_NAME_COOLDOWN_DAYS = 30;
const DISPLAY_NAME_COOLDOWN_MS =
  DISPLAY_NAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  const { messages, t, formatter } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: messages.api.signInForDisplayName },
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
      const nextDate = formatter.date(
        currentUser.displayNameUpdatedAt + DISPLAY_NAME_COOLDOWN_MS,
        { month: "short", day: "numeric", year: "numeric" }
      );
      const daysText = t(
        remainingDays === 1
          ? "leaderboards.daySingleCount"
          : "leaderboards.daysCount",
        { count: formatter.number(remainingDays) }
      );

      return NextResponse.json(
        {
          error: t("api.displayNameCooldown", {
            days: daysText,
            date: nextDate,
          }),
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
  const validation = validateDisplayNameLocal(raw, t);
  if (!validation.valid) {
    return NextResponse.json(
      { error: validation.error ?? messages.api.displayNameInvalid },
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
        error: t("api.displayNameTaken", { name: validation.trimmed }),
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
