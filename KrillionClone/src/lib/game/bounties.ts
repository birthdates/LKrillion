import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyBounties, userBountyProgress, userCallsigns, users } from "@/lib/db/schema";
import { TierId } from "./constants";
import { BOUNTY_CALLSIGNS } from "./callsigns";

export interface BountyTemplate {
  key: string;
  title: string;
  description: string;
  targetValue: number;
  kind: "round" | "dive";
  checkRound?: (answer: string, tier: TierId) => boolean;
  checkDive?: (
    results: { submittedAnswer: string; tier: TierId; score: number }[],
    totalScore: number,
    totalDepth: number
  ) => boolean;
}

export const BOUNTY_TEMPLATES: Record<string, BountyTemplate> = {
  letters_min_8: {
    key: "letters_min_8",
    title: "DEEP SPELL",
    description: "Submit a valid answer with 8 or more letters",
    targetValue: 1,
    kind: "round",
    checkRound: (answer, tier) => {
      if (tier === "miss") return false;
      const letters = answer.replace(/[^a-zA-Z]/g, "");
      return letters.length >= 8;
    },
  },
  letters_min_10: {
    key: "letters_min_10",
    title: "TRENCH LEXICON",
    description: "Submit a valid answer with 10 or more letters",
    targetValue: 1,
    kind: "round",
    checkRound: (answer, tier) => {
      if (tier === "miss") return false;
      const letters = answer.replace(/[^a-zA-Z]/g, "");
      return letters.length >= 10;
    },
  },
  start_vowel: {
    key: "start_vowel",
    title: "SURFACE CURRENT",
    description: "Submit 2 valid answers starting with A, E, I, O, or U",
    targetValue: 2,
    kind: "round",
    checkRound: (answer, tier) => {
      if (tier === "miss") return false;
      const trimmed = answer.trim().toUpperCase();
      return /^[AEIOU]/.test(trimmed);
    },
  },
  start_consonant_cluster: {
    key: "start_consonant_cluster",
    title: "REEF CUTTER",
    description: "Submit 3 valid answers starting with S, T, C, or P",
    targetValue: 3,
    kind: "round",
    checkRound: (answer, tier) => {
      if (tier === "miss") return false;
      const trimmed = answer.trim().toUpperCase();
      return /^[STCP]/.test(trimmed);
    },
  },
  contains_letter_k: {
    key: "contains_letter_k",
    title: "KRILL RADAR",
    description: "Submit any valid answer containing the letter 'K'",
    targetValue: 1,
    kind: "round",
    checkRound: (answer, tier) => {
      if (tier === "miss") return false;
      return /k/i.test(answer);
    },
  },
  single_dive_rare_2: {
    key: "single_dive_rare_2",
    title: "THERMOCLINE DROP",
    description: "Land 2 Rare (squid) or deeper answers in one Unlimited dive",
    targetValue: 1,
    kind: "dive",
    checkDive: (results) => {
      const qualifying = results.filter((r) =>
        ["rare", "deepcut", "krillion"].includes(r.tier)
      );
      return qualifying.length >= 2;
    },
  },
  single_dive_deepcut_1: {
    key: "single_dive_deepcut_1",
    title: "ANGLER'S LURE",
    description: "Land 1 Deep Cut (lantern) or Krillion in one Unlimited dive",
    targetValue: 1,
    kind: "dive",
    checkDive: (results) => {
      return results.some((r) => ["deepcut", "krillion"].includes(r.tier));
    },
  },
  single_dive_no_miss: {
    key: "single_dive_no_miss",
    title: "CLEAN TRAWL",
    description: "Complete an Unlimited dive with 0 Misses (all 7 rounds scored)",
    targetValue: 1,
    kind: "dive",
    checkDive: (results) => {
      return results.length === 7 && results.every((r) => r.tier !== "miss");
    },
  },
  single_dive_depth_3500: {
    key: "single_dive_depth_3500",
    title: "ABYSSAL FLOOR",
    description: "Reach -3,500m or deeper in a single Unlimited dive",
    targetValue: 1,
    kind: "dive",
    checkDive: (_results, _score, totalDepth) => {
      return totalDepth >= 3500;
    },
  },
  single_dive_depth_4500: {
    key: "single_dive_depth_4500",
    title: "HADAL DESCENT",
    description: "Reach -4,500m or deeper in a single Unlimited dive",
    targetValue: 1,
    kind: "dive",
    checkDive: (_results, _score, totalDepth) => {
      return totalDepth >= 4500;
    },
  },
};

export const ALL_BOUNTY_KEYS = Object.keys(BOUNTY_TEMPLATES);

/**
 * Returns YYYY-MM-DD in America/New_York (12:00 AM EST daily reset).
 */
export function getEasternDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

/**
 * Returns ISO week key (e.g. 2026-W47) based on America/New_York.
 * The week resets on Sunday at 23:59:59 EST (Monday 00:00:00 is day 1).
 */
export function getEasternWeekKey(date = new Date()): string {
  const easternDateStr = getEasternDateKey(date);
  const [yearStr, monthStr, dayStr] = easternDateStr.split("-").map(Number);
  const target = new Date(Date.UTC(yearStr, monthStr - 1, dayStr));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.getTime();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.getTime()) / 604800000);
  return `${yearStr}-W${String(weekNumber).padStart(2, "0")}`;
}

/**
 * Deterministically picks 3 distinct template keys for a given YYYY-MM-DD.
 */
export function getDailyBountyKeys(dateStr: string): string[] {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;
  }
  const pool = [...ALL_BOUNTY_KEYS];
  const selected: string[] = [];

  for (let i = 0; i < 3; i++) {
    const idx = (hash + i * 17) % pool.length;
    selected.push(pool.splice(idx, 1)[0]);
  }
  return selected;
}

/**
 * Ensures today's 3 universal daily bounties exist in the database.
 */
export async function ensureDailyBounties(dateStr: string) {
  const existing = await db
    .select()
    .from(dailyBounties)
    .where(eq(dailyBounties.date, dateStr));

  if (existing.length === 3) {
    return existing.sort((a, b) => a.bountyIndex - b.bountyIndex);
  }

  const keys = getDailyBountyKeys(dateStr);
  const now = Date.now();

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const tmpl = BOUNTY_TEMPLATES[key];
    const bountyId = `bounty_${dateStr}_${i}`;

    await db
      .insert(dailyBounties)
      .values({
        id: bountyId,
        date: dateStr,
        bountyIndex: i,
        templateKey: key,
        title: tmpl.title,
        description: tmpl.description,
        targetValue: tmpl.targetValue,
        createdAt: now,
      })
      .onConflictDoNothing();
  }

  const refreshed = await db
    .select()
    .from(dailyBounties)
    .where(eq(dailyBounties.date, dateStr));

  return refreshed.sort((a, b) => a.bountyIndex - b.bountyIndex);
}

export interface UserBountyItem {
  id: string; // bountyId
  bountyIndex: number;
  templateKey: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  isCompleted: boolean;
  completedAt: number | null;
  isRerolled: boolean;
  kind: "round" | "dive";
}

/**
 * Returns today's 3 bounties for a given user, applying any personal reroll override.
 */
export async function getUserBountiesState(
  userId: string | null,
  dateStr = getEasternDateKey()
): Promise<{
  bounties: UserBountyItem[];
  hasRerolledToday: boolean;
  lifetimeBounties: number;
}> {
  const baseBounties = await ensureDailyBounties(dateStr);

  if (!userId) {
    return {
      bounties: baseBounties.map((b) => {
        const tmpl = BOUNTY_TEMPLATES[b.templateKey];
        return {
          id: b.id,
          bountyIndex: b.bountyIndex,
          templateKey: b.templateKey,
          title: tmpl.title,
          description: tmpl.description,
          targetValue: tmpl.targetValue,
          currentValue: 0,
          isCompleted: false,
          completedAt: null,
          isRerolled: false,
          kind: tmpl.kind,
        };
      }),
      hasRerolledToday: false,
      lifetimeBounties: 0,
    };
  }

  const bountyIds = baseBounties.map((b) => b.id);
  const progressRows = await db
    .select()
    .from(userBountyProgress)
    .where(
      and(
        eq(userBountyProgress.userId, userId),
        eq(userBountyProgress.date, dateStr),
        inArray(userBountyProgress.bountyId, bountyIds)
      )
    );

  const progressMap = new Map(progressRows.map((r) => [r.bountyId, r]));
  const hasRerolledToday = progressRows.some((r) => r.isRerolled === 1);

  // Lifetime bounties count
  const lifetimeRes = await db
    .select({ count: sql<number>`count(*)` })
    .from(userBountyProgress)
    .where(
      and(
        eq(userBountyProgress.userId, userId),
        eq(userBountyProgress.isCompleted, 1)
      )
    );
  const lifetimeBounties = Number(lifetimeRes[0]?.count ?? 0);

  const bounties: UserBountyItem[] = baseBounties.map((b) => {
    const prog = progressMap.get(b.id);
    const effectiveKey = prog?.overrideTemplateKey || b.templateKey;
    const tmpl = BOUNTY_TEMPLATES[effectiveKey] ?? BOUNTY_TEMPLATES[b.templateKey];

    return {
      id: b.id,
      bountyIndex: b.bountyIndex,
      templateKey: effectiveKey,
      title: tmpl.title,
      description: tmpl.description,
      targetValue: tmpl.targetValue,
      currentValue: prog?.currentValue ?? 0,
      isCompleted: prog?.isCompleted === 1,
      completedAt: prog?.completedAt ?? null,
      isRerolled: prog?.isRerolled === 1,
      kind: tmpl.kind,
    };
  });

  return {
    bounties,
    hasRerolledToday,
    lifetimeBounties,
  };
}

/**
 * Checks if lifetime bounty count unlocks new bounty callsigns and grants them.
 */
export async function checkAndUnlockBountyCallsigns(
  userId: string
): Promise<string[]> {
  const completedRes = await db
    .select({ count: sql<number>`count(*)` })
    .from(userBountyProgress)
    .where(
      and(
        eq(userBountyProgress.userId, userId),
        eq(userBountyProgress.isCompleted, 1)
      )
    );
  const completedCount = Number(completedRes[0]?.count ?? 0);

  const newlyUnlocked: string[] = [];
  const now = Date.now();

  for (const callsign of BOUNTY_CALLSIGNS) {
    if (completedCount >= callsign.threshold) {
      const inserted = await db
        .insert(userCallsigns)
        .values({
          userId,
          callsignKey: callsign.key,
          unlockedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted.length > 0) {
        newlyUnlocked.push(callsign.key);

        // If user has no active callsign, set this newly unlocked one as active
        await db
          .update(users)
          .set({ activeCallsign: callsign.key })
          .where(and(eq(users.id, userId), sql`${users.activeCallsign} IS NULL`));
      }
    }
  }

  return newlyUnlocked;
}
