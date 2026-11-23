import { NextResponse } from "next/server";
import { and, desc, eq, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveSessions } from "@/lib/db/schema";
import { GAME_CONFIG } from "@/lib/game/constants";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";
import { getTodayDiveDateStr } from "@/lib/time";

const ARCHIVE_LIMIT = 5;

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("archive_read", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    const { messages } = await resolveServerI18n();
    return NextResponse.json(
      {
        requiresAuth: true,
        error: messages.api.signInToExploreArchive,
      },
      { status: 401 }
    );
  }

  const todayStr = getTodayDiveDateStr();

  const rows = await db
    .select({
      date: dailyDives.date,
      dayNumber: dailyDives.dayNumber,
      status: diveSessions.status,
      totalScore: diveSessions.totalScore,
    })
    .from(dailyDives)
    .leftJoin(
      diveSessions,
      and(
        eq(diveSessions.date, dailyDives.date),
        eq(diveSessions.playerId, authUser.userId)
      )
    )
    .where(lt(dailyDives.date, todayStr))
    .orderBy(desc(dailyDives.date))
    .limit(ARCHIVE_LIMIT);

  const items = rows.map((r) => {
    const score = r.totalScore ?? 0;
    return {
      date: r.date,
      dayNumber: r.dayNumber,
      status: (r.status as "unplayed" | "active" | "completed" | null) ?? "unplayed",
      score,
      depth: score * GAME_CONFIG.DEPTH_METERS_PER_POINT,
    };
  });

  return NextResponse.json({ dives: items });
}
