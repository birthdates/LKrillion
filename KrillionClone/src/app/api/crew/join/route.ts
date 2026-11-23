import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { crewMembers, crews } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function POST(req: Request) {
  const { messages } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  const existingMember = await db
    .select()
    .from(crewMembers)
    .where(eq(crewMembers.userId, authUser.userId))
    .limit(1);

  if (existingMember[0]) {
    return NextResponse.json(
      { error: messages.api.crewAlreadyMemberJoin },
      { status: 400 }
    );
  }

  let inviteCode: string;
  try {
    const body = await req.json();
    inviteCode = (body.inviteCode ?? "").trim().toUpperCase();
  } catch {
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  if (inviteCode.length !== 6) {
    return NextResponse.json(
      { error: messages.api.crewInviteLength },
      { status: 400 }
    );
  }

  const crewRows = await db
    .select()
    .from(crews)
    .where(eq(crews.inviteCode, inviteCode))
    .limit(1);

  const crew = crewRows[0];
  if (!crew) {
    return NextResponse.json(
      { error: messages.api.crewNotFoundCode },
      { status: 404 }
    );
  }

  // Count current members
  const countRes = await db
    .select({ count: sql<number>`count(*)` })
    .from(crewMembers)
    .where(eq(crewMembers.crewId, crew.id));

  const currentCount = Number(countRes[0]?.count ?? 0);
  if (currentCount >= 15) {
    return NextResponse.json(
      { error: messages.api.crewFull },
      { status: 409 }
    );
  }

  await db.insert(crewMembers).values({
    crewId: crew.id,
    userId: authUser.userId,
    role: "diver",
    joinedAt: Date.now(),
  });

  return NextResponse.json({
    success: true,
    crewId: crew.id,
    name: crew.name,
  });
}
