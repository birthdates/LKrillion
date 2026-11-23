import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { diveSessions, promptAnswers, prompts } from "@/lib/db/schema";
import { getPlayerId } from "@/lib/auth/player";
import { getDatasetRevealExamples } from "@/lib/ai/dataset-matcher";
import { getActiveDive } from "@/lib/game/dive-engine";
import { getOrSet } from "@/lib/cache/cache";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const { messages } = await resolveServerI18n();
  const ip = getClientIp(req);
  const rl = await checkRateLimit("reveal_read", ip, {
    limit: 30,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  if (!date) {
    return NextResponse.json(
      { error: messages.api.dateRequired },
      { status: 400 }
    );
  }

  const playerId = await getPlayerId();
  if (!playerId) {
    return NextResponse.json(
      { error: messages.api.completeDiveBeforeReveal },
      { status: 403 }
    );
  }

  const sessionRows = await db
    .select()
    .from(diveSessions)
    .where(
      and(eq(diveSessions.playerId, playerId), eq(diveSessions.date, date))
    )
    .limit(1);

  const session = sessionRows[0];
  if (!session || session.status !== "completed") {
    return NextResponse.json(
      { error: messages.api.answersRevealAfterDive },
      { status: 403 }
    );
  }

  const activeDive = await getActiveDive();
  if (activeDive && activeDive.date === date) {
    return NextResponse.json({ date, locked: true, prompts: [] });
  }

  // Cache reveal payload per date for 24 hours (86,400s)
  const cacheKey = `reveal:dive:${date}`;
  const revealed = await getOrSet(cacheKey, 86400, async () => {
    const divePrompts = await db
      .select()
      .from(prompts)
      .where(eq(prompts.date, date))
      .orderBy(asc(prompts.roundIndex));

    return Promise.all(
      divePrompts.map(async (p) => {
        if (p.templateKey) {
          const ds = await getDatasetRevealExamples(p.templateKey, p.paramsJson);
          return {
            id: p.id,
            roundIndex: p.roundIndex,
            text: p.text,
            krillionGems: ds.krillionGems.slice(0, 1),
            deepCuts: ds.deepCuts.slice(0, 5),
            rare: ds.rare.slice(0, 5),
            schooler: ds.schooler.slice(0, 5),
            plankton: ds.plankton.slice(0, 5),
          };
        }

        const answers = await db
          .select({
            canonical: promptAnswers.canonical,
            tier: promptAnswers.tier,
            score: promptAnswers.score,
          })
          .from(promptAnswers)
          .where(eq(promptAnswers.promptId, p.id));

        return {
          id: p.id,
          roundIndex: p.roundIndex,
          text: p.text,
          krillionGems: answers.filter((a) => a.tier === "krillion").slice(0, 1),
          deepCuts: answers.filter((a) => a.tier === "deepcut").slice(0, 5),
          rare: answers.filter((a) => a.tier === "rare").slice(0, 5),
          schooler: answers.filter((a) => a.tier === "schooler").slice(0, 5),
          plankton: answers.filter((a) => a.tier === "plankton").slice(0, 5),
        };
      })
    );
  });

  return NextResponse.json({ date, prompts: revealed });
}
