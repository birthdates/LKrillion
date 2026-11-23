import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { leaveCrew } from "@/lib/game/crews";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST() {
  const { messages } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  const result = await leaveCrew(authUser.userId);
  if (!result.success) {
    return NextResponse.json(
      { error: messages.api.crewNotInCrew },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    crewDeleted: result.crewDeleted,
    newCaptainId: result.newCaptainId,
  });
}
