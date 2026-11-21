import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { diveSessions, promptAnswers, prompts } from "@/lib/db/schema";
import { getPlayerId } from "@/lib/player";
import { getDatasetRevealExamples } from "@/lib/dataset-matcher";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const date = searchParams.get("date");
  if (!date) {
    return NextResponse.json(
      { error: "date query param is required." },
      { status: 400 }
    );
  }

  const playerId = await getPlayerId();
  if (!playerId) {
    return NextResponse.json(
      { error: "Complete the dive before viewing revealed answers." },
      { status: 403 }
    );
  }

  const session = await db
    .select()
    .from(diveSessions)
    .where(
      and(eq(diveSessions.playerId, playerId), eq(diveSessions.date, date))
    )
    .get();

  if (!session || session.status !== "completed") {
    return NextResponse.json(
      { error: "Answers are only revealed after completing the dive." },
      { status: 403 }
    );
  }

  const divePrompts = await db
    .select()
    .from(prompts)
    .where(eq(prompts.date, date))
    .orderBy(asc(prompts.roundIndex))
    .all();

  const revealed = await Promise.all(
    divePrompts.map(async (p) => {
      if (p.templateKey) {
        const ds = await getDatasetRevealExamples(p.templateKey, p.paramsJson);
        return {
          id: p.id,
          roundIndex: p.roundIndex,
          text: p.text,
          krillionGems: ds.krillionGems,
          deepCuts: ds.deepCuts,
          plankton: ds.plankton,
        };
      }

      const answers = await db
        .select({
          canonical: promptAnswers.canonical,
          tier: promptAnswers.tier,
          score: promptAnswers.score,
        })
        .from(promptAnswers)
        .where(eq(promptAnswers.promptId, p.id))
        .all();

      return {
        id: p.id,
        roundIndex: p.roundIndex,
        text: p.text,
        krillionGems: answers.filter((a) => a.tier === "krillion"),
        deepCuts: answers.filter((a) => a.tier === "deepcut").slice(0, 5),
        plankton: answers.filter((a) => a.tier === "plankton").slice(0, 5),
      };
    })
  );

  return NextResponse.json({ date, prompts: revealed });
}
