import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { crewMembers } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { userId: targetUserId } = await params;

  if (targetUserId === authUser.userId) {
    return NextResponse.json(
      { error: "Captains cannot kick themselves. Use /api/crew/leave instead." },
      { status: 400 }
    );
  }

  // Verify caller is Captain
  const captainRows = await db
    .select({ crewId: crewMembers.crewId, role: crewMembers.role })
    .from(crewMembers)
    .where(eq(crewMembers.userId, authUser.userId))
    .limit(1);

  if (!captainRows[0] || captainRows[0].role !== "captain") {
    return NextResponse.json(
      { error: "Only the crew Captain can kick members." },
      { status: 403 }
    );
  }

  const crewId = captainRows[0].crewId;

  // Verify target is in the same crew
  const targetMember = await db
    .select()
    .from(crewMembers)
    .where(
      and(
        eq(crewMembers.crewId, crewId),
        eq(crewMembers.userId, targetUserId)
      )
    )
    .limit(1);

  if (!targetMember[0]) {
    return NextResponse.json(
      { error: "Target user is not a member of your crew." },
      { status: 404 }
    );
  }

  await db
    .delete(crewMembers)
    .where(
      and(
        eq(crewMembers.crewId, crewId),
        eq(crewMembers.userId, targetUserId)
      )
    );

  return NextResponse.json({
    success: true,
    kickedUserId: targetUserId,
  });
}
