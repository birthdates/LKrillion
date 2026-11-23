import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { userCallsigns, users } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { CALLSIGNS, getCallsign } from "@/lib/game/callsigns";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET() {
  const [authUser, { messages }] = await Promise.all([
    getAuthenticatedUser(),
    resolveServerI18n(),
  ]);
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  const userRows = await db
    .select({ activeCallsign: users.activeCallsign })
    .from(users)
    .where(eq(users.id, authUser.userId))
    .limit(1);

  const activeCallsign = userRows[0]?.activeCallsign ?? null;

  const unlockedRows = await db
    .select()
    .from(userCallsigns)
    .where(eq(userCallsigns.userId, authUser.userId));

  const unlockedSet = new Set(unlockedRows.map((r) => r.callsignKey));

  const catalog = Object.values(CALLSIGNS).map((c) => ({
    ...c,
    unlocked: unlockedSet.has(c.key),
  }));

  return NextResponse.json({
    activeCallsign,
    callsigns: catalog,
  });
}

export async function POST(req: Request) {
  const [authUser, { messages }] = await Promise.all([
    getAuthenticatedUser(),
    resolveServerI18n(),
  ]);
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  let callsignKey: string | null = null;
  try {
    const body = await req.json();
    callsignKey = body.callsignKey ?? null;
  } catch {
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  if (callsignKey !== null) {
    const valid = getCallsign(callsignKey);
    if (!valid) {
      return NextResponse.json({ error: messages.api.unknownCallsign }, { status: 400 });
    }

    const hasUnlocked = await db
      .select()
      .from(userCallsigns)
      .where(
        and(
          eq(userCallsigns.userId, authUser.userId),
          eq(userCallsigns.callsignKey, callsignKey)
        )
      )
      .limit(1);

    if (!hasUnlocked[0]) {
      return NextResponse.json(
        { error: messages.api.callsignNotUnlocked },
        { status: 403 }
      );
    }
  }

  await db
    .update(users)
    .set({ activeCallsign: callsignKey })
    .where(eq(users.id, authUser.userId));

  return NextResponse.json({
    success: true,
    activeCallsign: callsignKey,
  });
}
