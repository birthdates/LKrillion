import { NextResponse } from "next/server";
import { and, asc, desc, eq, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { dailyDives, diveResults, diveSessions, prompts, promptAnswers } from "@/lib/db/schema";
import { getPlayerId } from "@/lib/auth/player";
import { getActiveDive } from "@/lib/game/dive-engine";
import { getDatasetRevealExamples } from "@/lib/ai/dataset-matcher";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit("dive_yesterday", ip, {
    limit: 60,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const playerId = await getPlayerId();

  // Find yesterday's date relative to active dive
  const activeDive = await getActiveDive();
  const currentDate = activeDive ? activeDive.date : new Date().toISOString().slice(0, 10);

  // Look for the most recent dive strictly before today's date
  const pastDives = await db
    .select()
    .from(dailyDives)
    .where(lt(dailyDives.date, currentDate))
    .orderBy(desc(dailyDives.date))
    .limit(1);

  const yesterdayDive = pastDives[0];
  if (!yesterdayDive) {
    return NextResponse.json({
      hasYesterday: false,
      hasPlayedYesterday: false,
      date: null,
      dayNumber: null,
      prompts: [],
      results: [],
      revealed: [],
    });
  }

  // Fetch yesterday's prompts
  const yesterdayPrompts = await db
    .select()
    .from(prompts)
    .where(eq(prompts.date, yesterdayDive.date))
    .orderBy(asc(prompts.roundIndex));

  // Fetch player's session and results for yesterday if played
  let userResults: {
    roundIndex: number;
    promptId: string;
    submittedAnswer: string;
    matchedCanonical: string | null;
    tier: string;
    score: number;
    promptText?: string;
  }[] = [];

  if (playerId) {
    const sessionRows = await db
      .select()
      .from(diveSessions)
      .where(
        and(
          eq(diveSessions.playerId, playerId),
          eq(diveSessions.date, yesterdayDive.date),
          eq(diveSessions.status, "completed")
        )
      )
      .limit(1);

    if (sessionRows[0]) {
      const resultsRows = await db
        .select()
        .from(diveResults)
        .where(eq(diveResults.runId, sessionRows[0].runId))
        .orderBy(asc(diveResults.roundIndex));

      const promptMap = new Map(yesterdayPrompts.map((p) => [p.id, p.text]));
      userResults = resultsRows.map((r) => ({
        roundIndex: r.roundIndex,
        promptId: r.promptId,
        submittedAnswer: r.submittedAnswer,
        matchedCanonical: r.matchedCanonical,
        tier: r.tier,
        score: r.score,
        promptText: promptMap.get(r.promptId),
      }));
    }
  }

  // Generate top 5 answers per rarity (and 1 for LKRILLION) for yesterday's prompts
  const revealed = await Promise.all(
    yesterdayPrompts.map(async (p) => {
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

  return NextResponse.json({
    hasYesterday: true,
    hasPlayedYesterday: userResults.length > 0,
    date: yesterdayDive.date,
    dayNumber: yesterdayDive.dayNumber,
    prompts: yesterdayPrompts.map((p) => ({
      id: p.id,
      roundIndex: p.roundIndex,
      text: p.text,
    })),
    results: userResults,
    revealed,
  });
}
