import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  crewMembers,
  crews,
  crewWeeklyDepth,
  notifications,
  userCallsigns,
  users,
} from "@/lib/db/schema";
import { getEasternWeekKey } from "./bounties";
import { CREW_CALLSIGNS } from "./callsigns";

const INVITE_CHARS = "ACDEFGHJKLMNPQRSTUVWXYZ2345679"; // No B, 8, O, 0, I, 1

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * INVITE_CHARS.length);
    code += INVITE_CHARS[idx];
  }
  return code;
}

export function normalizeCrewName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export const CREW_MILESTONE_TIERS = [
  { tier: 1, depth: 25_000, callsignKey: "flotilla_ace", name: "Sunlit Shelf" },
  { tier: 2, depth: 75_000, callsignKey: "pelagic_vanguard", name: "Twilight Drop" },
  { tier: 3, depth: 150_000, callsignKey: "trench_kraken", name: "Midnight Trench" },
  { tier: 4, depth: 300_000, callsignKey: "leviathan_swarm", name: "Hadal Floor" },
];

export function getCrewMilestoneTier(depthMeters: number): number {
  let tier = 0;
  for (const m of CREW_MILESTONE_TIERS) {
    if (depthMeters >= m.depth) {
      tier = m.tier;
    }
  }
  return tier;
}

/**
 * Atomically increments crew weekly depth upon completing a Daily Dive.
 * If a new milestone tier is hit, atomically updates notified_tier and notifies all members.
 */
export async function recordDailyDiveToCrew(
  userId: string,
  depthMeters: number
): Promise<{
  crewId: string | null;
  newTierUnlocked: number | null;
}> {
  if (depthMeters <= 0) return { crewId: null, newTierUnlocked: null };

  const memberRows = await db
    .select({ crewId: crewMembers.crewId })
    .from(crewMembers)
    .where(eq(crewMembers.userId, userId))
    .limit(1);

  if (!memberRows[0]) return { crewId: null, newTierUnlocked: null };
  const crewId = memberRows[0].crewId;
  const weekKey = getEasternWeekKey();
  const now = Date.now();

  // Atomically upsert weekly depth row
  const existingRows = await db
    .select()
    .from(crewWeeklyDepth)
    .where(
      and(
        eq(crewWeeklyDepth.crewId, crewId),
        eq(crewWeeklyDepth.weekKey, weekKey)
      )
    )
    .limit(1);

  let totalDepth = depthMeters;
  let currentNotifiedTier = 0;

  if (existingRows[0]) {
    currentNotifiedTier = existingRows[0].notifiedTier;
    const updated = await db
      .update(crewWeeklyDepth)
      .set({
        depthMeters: sql`${crewWeeklyDepth.depthMeters} + ${depthMeters}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(crewWeeklyDepth.crewId, crewId),
          eq(crewWeeklyDepth.weekKey, weekKey)
        )
      )
      .returning();
    totalDepth = updated[0]?.depthMeters ?? (existingRows[0].depthMeters + depthMeters);
  } else {
    const inserted = await db
      .insert(crewWeeklyDepth)
      .values({
        crewId,
        weekKey,
        depthMeters,
        notifiedTier: 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [crewWeeklyDepth.crewId, crewWeeklyDepth.weekKey],
        set: {
          depthMeters: sql`${crewWeeklyDepth.depthMeters} + ${depthMeters}`,
          updatedAt: now,
        },
      })
      .returning();
    totalDepth = inserted[0]?.depthMeters ?? depthMeters;
  }

  const newTier = getCrewMilestoneTier(totalDepth);

  // Check if a new milestone tier was reached that hasn't been notified yet
  if (newTier > currentNotifiedTier) {
    // Conditional update guarantees only 1 concurrent process executes the notification dispatch
    const updatedTier = await db
      .update(crewWeeklyDepth)
      .set({ notifiedTier: newTier, updatedAt: now })
      .where(
        and(
          eq(crewWeeklyDepth.crewId, crewId),
          eq(crewWeeklyDepth.weekKey, weekKey),
          sql`${crewWeeklyDepth.notifiedTier} < ${newTier}`
        )
      )
      .returning();

    if (updatedTier.length > 0) {
      // Find milestone definition
      const milestone = CREW_MILESTONE_TIERS.find((m) => m.tier === newTier);
      if (milestone) {
        // Query all crew members
        const allMembers = await db
          .select({ userId: crewMembers.userId })
          .from(crewMembers)
          .where(eq(crewMembers.crewId, crewId));

        const callsignKey = milestone.callsignKey;
        const callsignDef = CREW_CALLSIGNS.find((c) => c.key === callsignKey);
        const expiresAt = now + 3 * 24 * 60 * 60 * 1000; // 3 days

        for (const m of allMembers) {
          // Unlock callsign for member
          await db
            .insert(userCallsigns)
            .values({
              userId: m.userId,
              callsignKey,
              unlockedAt: now,
            })
            .onConflictDoNothing();

          // Auto-equip if user has no active callsign
          await db
            .update(users)
            .set({ activeCallsign: callsignKey })
            .where(
              and(eq(users.id, m.userId), sql`${users.activeCallsign} IS NULL`)
            );

          // Dispatch in-app notification
          await db.insert(notifications).values({
            id: `notif_crew_${crewId}_t${newTier}_${m.userId}_${Date.now()}`,
            userId: m.userId,
            type: "crew_milestone",
            title: `⚓ CREW HIT ${milestone.name.toUpperCase()}!`,
            body: `Your crew pooled -${totalDepth.toLocaleString()}m this week! Unlocked callsign [${callsignDef?.name ?? milestone.name}].`,
            linkUrl: "/leaderboards?tab=crew",
            createdAt: now,
            expiresAt,
          });
        }
      }
      return { crewId, newTierUnlocked: newTier };
    }
  }

  return { crewId, newTierUnlocked: null };
}

/**
 * Handles a member leaving a crew, with automatic Captain reassignment or crew deletion.
 */
export async function leaveCrew(userId: string): Promise<{
  success: boolean;
  crewDeleted: boolean;
  newCaptainId: string | null;
}> {
  const memberRows = await db
    .select({
      crewId: crewMembers.crewId,
      role: crewMembers.role,
    })
    .from(crewMembers)
    .where(eq(crewMembers.userId, userId))
    .limit(1);

  if (!memberRows[0]) return { success: false, crewDeleted: false, newCaptainId: null };

  const { crewId, role } = memberRows[0];

  if (role !== "captain") {
    // Normal diver departure
    await db.delete(crewMembers).where(eq(crewMembers.userId, userId));
    return { success: true, crewDeleted: false, newCaptainId: null };
  }

  // Captain is leaving: find other members ordered by joinedAt ASC
  const otherMembers = await db
    .select({ userId: crewMembers.userId })
    .from(crewMembers)
    .where(and(eq(crewMembers.crewId, crewId), sql`${crewMembers.userId} != ${userId}`))
    .orderBy(asc(crewMembers.joinedAt))
    .limit(1);

  if (otherMembers.length === 0) {
    // Sole member leaving: delete the crew completely
    await db.delete(crews).where(eq(crews.id, crewId));
    return { success: true, crewDeleted: true, newCaptainId: null };
  }

  // Promote the longest-tenured member to Captain
  const newCaptainId = otherMembers[0].userId;
  await db
    .update(crews)
    .set({ captainId: newCaptainId })
    .where(eq(crews.id, crewId));

  await db
    .update(crewMembers)
    .set({ role: "captain" })
    .where(and(eq(crewMembers.crewId, crewId), eq(crewMembers.userId, newCaptainId)));

  // Remove departing captain from crew_members
  await db.delete(crewMembers).where(eq(crewMembers.userId, userId));

  return { success: true, crewDeleted: false, newCaptainId };
}
