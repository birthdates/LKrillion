import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  unlimitedAnswers,
  unlimitedPrompts,
  unlimitedSessions,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import { getDatasetRevealExamples } from "@/lib/ai/dataset-matcher";
import { getOrSet } from "@/lib/cache/cache";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { resolveServerI18n } from "@/lib/i18n/server";

export async function GET(req: Request) {
  const { messages } = await resolveServerI18n();
  const ip = getClientIp(req);
  const rl = await checkRateLimit("unlimited_reveal_read", ip, {
    limit: 30,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const { searchParams } = new URL(req.url);
  const runId = searchParams.get("runId");
  if (!runId) {
    return NextResponse.json({ error: messages.api.runIdRequired }, { status: 400 });
  }

  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json({ error: messages.api.unauthorized }, { status: 401 });
  }
  const playerId = authUser.userId;

  const sessionRows = await db
    .select()
    .from(unlimitedSessions)
    .where(
      and(
        eq(unlimitedSessions.runId, runId),
        eq(unlimitedSessions.playerId, playerId)
      )
    )
    .limit(1);

  const session = sessionRows[0];

  if (!session || session.status !== "completed") {
    return NextResponse.json(
      { error: messages.api.completeDiveFirst },
      { status: 403 }
    );
  }

  const cacheKey = `reveal:unlimited:${runId}`;
  const revealed = await getOrSet(cacheKey, 86400, async () => {
    const gamePrompts = await db
      .select()
      .from(unlimitedPrompts)
      .where(eq(unlimitedPrompts.gameId, session.gameId))
      .orderBy(asc(unlimitedPrompts.roundIndex));

    return Promise.all(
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
          .where(eq(unlimitedAnswers.promptId, p.id));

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

  return NextResponse.json({ runId, prompts: revealed });
}
