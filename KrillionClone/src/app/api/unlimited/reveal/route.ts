import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  unlimitedAnswers,
  unlimitedPrompts,
  unlimitedSessions,
} from "@/lib/db/schema";
import { getPlayerId } from "@/lib/player";
import { getDatasetRevealExamples } from "@/lib/dataset-matcher";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const runId = searchParams.get("runId");
  if (!runId) {
    return NextResponse.json({ error: "runId is required." }, { status: 400 });
  }

  const playerId = await getPlayerId();
  if (!playerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const session = await db
    .select()
    .from(unlimitedSessions)
    .where(
      and(
        eq(unlimitedSessions.runId, runId),
        eq(unlimitedSessions.playerId, playerId)
      )
    )
    .get();

  if (!session || session.status !== "completed") {
    return NextResponse.json(
      { error: "Complete the dive first." },
      { status: 403 }
    );
  }

  const gamePrompts = await db
    .select()
    .from(unlimitedPrompts)
    .where(eq(unlimitedPrompts.gameId, session.gameId))
    .orderBy(asc(unlimitedPrompts.roundIndex))
    .all();

  const revealed = await Promise.all(
    gamePrompts.map(async (p) => {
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
          canonical: unlimitedAnswers.canonical,
          tier: unlimitedAnswers.tier,
          score: unlimitedAnswers.score,
        })
        .from(unlimitedAnswers)
        .where(eq(unlimitedAnswers.promptId, p.id))
        .all();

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

  return NextResponse.json({ runId, prompts: revealed });
}
