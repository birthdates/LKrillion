import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getEasternDateKey, getUserBountiesState } from "@/lib/game/bounties";

export async function GET() {
  const authUser = await getAuthenticatedUser();
  const dateStr = getEasternDateKey();
  const state = await getUserBountiesState(authUser?.userId ?? null, dateStr);

  return NextResponse.json({
    date: dateStr,
    bounties: state.bounties,
    hasRerolledToday: state.hasRerolledToday,
    lifetimeBounties: state.lifetimeBounties,
  });
}
