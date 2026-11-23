import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { userBountyProgress } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import {
  ALL_BOUNTY_KEYS,
  getEasternDateKey,
  getUserBountiesState,
} from "@/lib/game/bounties";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(req: Request) {
  const { messages } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  let bountyIndex: number;
  try {
    const body = await req.json();
    bountyIndex = body.bountyIndex;
    if (![0, 1, 2].includes(bountyIndex)) {
      return NextResponse.json(
        { error: messages.api.invalidBody },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  const dateStr = getEasternDateKey();
  const state = await getUserBountiesState(authUser.userId, dateStr);

  if (state.hasRerolledToday) {
    return NextResponse.json(
      { error: messages.api.bountyRerollUsed },
      { status: 400 }
    );
  }

  const targetBounty = state.bounties.find((b) => b.bountyIndex === bountyIndex);
  if (!targetBounty) {
    return NextResponse.json({ error: messages.api.bountyNotFound }, { status: 404 });
  }

  if (targetBounty.isCompleted) {
    return NextResponse.json(
      { error: messages.api.bountyAlreadyCompleted },
      { status: 400 }
    );
  }

  const activeKeys = new Set(state.bounties.map((b) => b.templateKey));
  const availablePool = ALL_BOUNTY_KEYS.filter((k) => !activeKeys.has(k));

  if (availablePool.length === 0) {
    return NextResponse.json(
      { error: messages.api.bountyNoTemplates },
      { status: 500 }
    );
  }

  const newTemplateKey =
    availablePool[Math.floor(Math.random() * availablePool.length)];

  // Upsert user_bounty_progress
  await db
    .insert(userBountyProgress)
    .values({
      userId: authUser.userId,
      bountyId: targetBounty.id,
      date: dateStr,
      currentValue: 0,
      isCompleted: 0,
      isRerolled: 1,
      overrideTemplateKey: newTemplateKey,
    })
    .onConflictDoUpdate({
      target: [userBountyProgress.userId, userBountyProgress.bountyId],
      set: {
        isRerolled: 1,
        overrideTemplateKey: newTemplateKey,
        currentValue: 0,
        isCompleted: 0,
        completedAt: null,
      },
    });

  const updatedState = await getUserBountiesState(authUser.userId, dateStr);

  return NextResponse.json({
    success: true,
    bounties: updatedState.bounties,
    hasRerolledToday: updatedState.hasRerolledToday,
    lifetimeBounties: updatedState.lifetimeBounties,
  });
}
