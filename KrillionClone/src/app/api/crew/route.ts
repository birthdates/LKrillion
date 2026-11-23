import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  crewMembers,
  crews,
  crewWeeklyDepth,
  diveSessions,
  users,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getEasternDateKey, getEasternWeekKey } from "@/lib/game/bounties";
import {
  CREW_MILESTONE_TIERS,
  generateInviteCode,
  getCrewMilestoneTier,
  normalizeCrewName,
} from "@/lib/game/crews";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET() {
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ isLoggedIn: false, inCrew: false });
  }

  const memberRows = await db
    .select({
      crewId: crewMembers.crewId,
      role: crewMembers.role,
      joinedAt: crewMembers.joinedAt,
    })
    .from(crewMembers)
    .where(eq(crewMembers.userId, authUser.userId))
    .limit(1);

  if (!memberRows[0]) {
    return NextResponse.json({
      isLoggedIn: true,
      inCrew: false,
    });
  }

  const { crewId, role: userRole } = memberRows[0];

  const crewRows = await db
    .select()
    .from(crews)
    .where(eq(crews.id, crewId))
    .limit(1);

  const crew = crewRows[0];
  if (!crew) {
    return NextResponse.json({
      isLoggedIn: true,
      inCrew: false,
    });
  }

  const isCaptain = crew.captainId === authUser.userId;
  const easternDate = getEasternDateKey();
  const weekKey = getEasternWeekKey();

  // Weekly depth
  const depthRows = await db
    .select()
    .from(crewWeeklyDepth)
    .where(
      and(
        eq(crewWeeklyDepth.crewId, crewId),
        eq(crewWeeklyDepth.weekKey, weekKey)
      )
    )
    .limit(1);

  const weeklyDepthMeters = depthRows[0]?.depthMeters ?? 0;
  const currentTier = getCrewMilestoneTier(weeklyDepthMeters);
  const nextMilestone =
    CREW_MILESTONE_TIERS.find((m) => m.depth > weeklyDepthMeters) ?? null;

  // Members list
  const members = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      activeCallsign: users.activeCallsign,
      role: crewMembers.role,
      joinedAt: crewMembers.joinedAt,
    })
    .from(crewMembers)
    .innerJoin(users, eq(crewMembers.userId, users.id))
    .where(eq(crewMembers.crewId, crewId));

  // Today's daily dive scores for members
  const memberIds = members.map((m) => m.userId);
  const todayRuns =
    memberIds.length > 0
      ? await db
          .select({
            playerId: diveSessions.playerId,
            score: diveSessions.totalScore,
            status: diveSessions.status,
          })
          .from(diveSessions)
          .where(
            and(
              eq(diveSessions.date, easternDate),
              inArray(diveSessions.playerId, memberIds)
            )
          )
      : [];

  const todayRunMap = new Map(todayRuns.map((r) => [r.playerId, r]));

  const roster = members.map((m) => {
    const run = todayRunMap.get(m.userId);
    const score = run?.score ?? 0;
    const depth = score * 10;
    const hasCompletedToday = run?.status === "completed";

    return {
      userId: m.userId,
      displayName: m.displayName || "Anonymous Diver",
      avatarUrl: m.avatarUrl,
      activeCallsign: m.activeCallsign,
      role: m.role,
      joinedAt: m.joinedAt,
      isCurrentUser: m.userId === authUser.userId,
      todayScore: score,
      todayDepth: depth,
      hasCompletedToday,
    };
  });

  // Sort roster: completed first by score desc, then uncompleted
  roster.sort((a, b) => {
    if (a.hasCompletedToday !== b.hasCompletedToday) {
      return a.hasCompletedToday ? -1 : 1;
    }
    return b.todayScore - a.todayScore;
  });

  return NextResponse.json({
    isLoggedIn: true,
    inCrew: true,
    crew: {
      id: crew.id,
      name: crew.name,
      inviteCode: crew.inviteCode,
      captainId: crew.captainId,
      createdAt: crew.createdAt,
      isCaptain,
      userRole,
      memberCount: members.length,
      maxMembers: 15,
      weeklyDepthMeters,
      currentTier,
      nextMilestone,
      milestones: CREW_MILESTONE_TIERS,
    },
    roster,
  });
}

export async function POST(req: Request) {
  const { messages, t } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  // Check if user already in a crew
  const existingMember = await db
    .select()
    .from(crewMembers)
    .where(eq(crewMembers.userId, authUser.userId))
    .limit(1);

  if (existingMember[0]) {
    return NextResponse.json(
      { error: messages.api.crewAlreadyMemberCreate },
      { status: 400 }
    );
  }

  let name: string;
  try {
    const body = await req.json();
    name = (body.name ?? "").trim();
  } catch {
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  if (name.length < 3 || name.length > 20) {
    return NextResponse.json(
      { error: messages.api.crewNameLength },
      { status: 400 }
    );
  }

  if (!/^[a-zA-Z0-9 ]+$/.test(name)) {
    return NextResponse.json(
      { error: messages.api.crewNameChars },
      { status: 400 }
    );
  }

  const normalized = normalizeCrewName(name);

  // Check uniqueness
  const existingName = await db
    .select()
    .from(crews)
    .where(eq(crews.nameNormalized, normalized))
    .limit(1);

  if (existingName[0]) {
    return NextResponse.json(
      { error: t("api.crewNameTaken", { name }) },
      { status: 409 }
    );
  }

  const crewId = `crew_${Math.random().toString(36).slice(2, 9)}`;
  const now = Date.now();

  // Generate unique invite code
  let inviteCode = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    const clash = await db
      .select()
      .from(crews)
      .where(eq(crews.inviteCode, code))
      .limit(1);
    if (!clash[0]) {
      inviteCode = code;
      break;
    }
  }

  if (!inviteCode) {
    return NextResponse.json(
      { error: messages.api.crewInviteGenFailed },
      { status: 500 }
    );
  }

  await db.insert(crews).values({
    id: crewId,
    name,
    nameNormalized: normalized,
    inviteCode,
    captainId: authUser.userId,
    createdAt: now,
  });

  await db.insert(crewMembers).values({
    crewId,
    userId: authUser.userId,
    role: "captain",
    joinedAt: now,
  });

  return NextResponse.json({
    success: true,
    crewId,
    inviteCode,
    name,
  });
}

export async function PATCH(req: Request) {
  const { messages, t } = await resolveServerI18n();
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }

  const memberRows = await db
    .select({
      crewId: crewMembers.crewId,
      role: crewMembers.role,
    })
    .from(crewMembers)
    .where(eq(crewMembers.userId, authUser.userId))
    .limit(1);

  if (!memberRows[0] || memberRows[0].role !== "captain") {
    return NextResponse.json(
      { error: messages.api.crewCaptainRenameOnly },
      { status: 403 }
    );
  }

  const crewId = memberRows[0].crewId;

  let name: string;
  try {
    const body = await req.json();
    name = (body.name ?? "").trim();
  } catch {
    return NextResponse.json({ error: messages.api.invalidBody }, { status: 400 });
  }

  if (name.length < 3 || name.length > 20) {
    return NextResponse.json(
      { error: messages.api.crewNameLength },
      { status: 400 }
    );
  }

  if (!/^[a-zA-Z0-9 ]+$/.test(name)) {
    return NextResponse.json(
      { error: messages.api.crewNameChars },
      { status: 400 }
    );
  }

  const normalized = normalizeCrewName(name);

  // Check name uniqueness (excluding current crew)
  const existingName = await db
    .select()
    .from(crews)
    .where(
      and(
        eq(crews.nameNormalized, normalized),
        sql`${crews.id} != ${crewId}`
      )
    )
    .limit(1);

  if (existingName[0]) {
    return NextResponse.json(
      { error: t("api.crewNameTaken", { name }) },
      { status: 409 }
    );
  }

  await db
    .update(crews)
    .set({ name, nameNormalized: normalized })
    .where(eq(crews.id, crewId));

  return NextResponse.json({
    success: true,
    name,
  });
}
