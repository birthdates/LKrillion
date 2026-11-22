import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { leaveCrew } from "@/lib/game/crews";

export async function POST() {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await leaveCrew(authUser.userId);
  if (!result.success) {
    return NextResponse.json(
      { error: "You are not currently in a crew." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    crewDeleted: result.crewDeleted,
    newCaptainId: result.newCaptainId,
  });
}
