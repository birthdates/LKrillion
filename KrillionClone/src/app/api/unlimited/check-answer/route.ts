import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  unlimitedAnswers,
  unlimitedPrompts,
  unlimitedResults,
  unlimitedSessions,
  userBountyProgress,
} from "@/lib/db/schema";
import { GAME_CONFIG, TierId } from "@/lib/game/constants";
import { getAuthenticatedUser } from "@/lib/auth/auth";
import {
  BOUNTY_TEMPLATES,
  checkAndUnlockBountyCallsigns,
  getEasternDateKey,
  getUserBountiesState,
} from "@/lib/game/bounties";
import {
  findBestAnswerMatch,
  formatCanonicalAnswer,
  normalizeAnswer,
  shouldConfirmCorrection,
} from "@/lib/game/normalize";
import { matchDatasetPrompt } from "@/lib/ai/dataset-matcher";
import { getClientIp } from "@/lib/security/ip";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

interface CachedUnlimitedBank {
  rows: (typeof unlimitedAnswers.$inferSelect)[];
  exactMap: Map<string, typeof unlimitedAnswers.$inferSelect>;
  aliasMap: Map<string, typeof unlimitedAnswers.$inferSelect>;
}

const unlimitedBankCache = new Map<string, CachedUnlimitedBank>();

function buildUnlimitedBank(
  rows: (typeof unlimitedAnswers.$inferSelect)[]
): CachedUnlimitedBank {
  const exactMap = new Map<string, typeof unlimitedAnswers.$inferSelect>();
  const aliasMap = new Map<string, typeof unlimitedAnswers.$inferSelect>();

  for (const r of rows) {
    const norm = r.normalized;
    if (norm && !exactMap.has(norm)) {
      exactMap.set(norm, r);
    }
    let aliases: string[] = [];
    try {
      aliases = JSON.parse(r.aliasesJson || "[]") as string[];
    } catch {
      aliases = [];
    }
    (r as typeof r & { parsedAliases?: string[] }).parsedAliases = aliases;
    for (const a of aliases) {
      const an = normalizeAnswer(a);
      if (an && !aliasMap.has(an) && !exactMap.has(an)) {
        aliasMap.set(an, r);
      }
    }
  }

  return { rows, exactMap, aliasMap };
}

async function matchUnlimitedAnswer(
  promptId: string,
  rawAnswer: string,
  _promptText: string,
  templateKey?: string | null,
  paramsJson?: string | null
): Promise<{
  tier: TierId;
  score: number;
  matchedCanonical: string | null;
  wasFuzzy: boolean;
}> {
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) {
    return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
  }

  // 0. Zero-copy Dataset Engine lookup (IMDb, Geo, Wikidata)
  if (templateKey) {
    const dsMatch = await matchDatasetPrompt(templateKey, paramsJson, rawAnswer);
    if (dsMatch) {
      return dsMatch;
    }
  }

  // 1. In-memory / Pre-seeded Answer Bank with O(1) exact and alias lookups (< 0.01ms)
  let bank = unlimitedBankCache.get(promptId);
  if (!bank) {
    const rows = await db
      .select()
      .from(unlimitedAnswers)
      .where(eq(unlimitedAnswers.promptId, promptId));
    bank = buildUnlimitedBank(rows);
    unlimitedBankCache.set(promptId, bank);
  }

  // Fast O(1) exact match
  const exactMatch = bank.exactMap.get(norm);
  if (exactMatch) {
    return {
      tier: exactMatch.tier as TierId,
      score: exactMatch.score,
      matchedCanonical: exactMatch.canonical,
      wasFuzzy: false,
    };
  }

  // Fast O(1) alias match
  const aliasMatch = bank.aliasMap.get(norm);
  if (aliasMatch) {
    return {
      tier: aliasMatch.tier as TierId,
      score: aliasMatch.score,
      matchedCanonical: aliasMatch.canonical,
      wasFuzzy: false,
    };
  }

  // Fast fuzzy, segment, Roman numeral, and acronym match (< 0.15ms)
  const localMatch = findBestAnswerMatch(rawAnswer, bank.rows);
  if (localMatch) {
    return {
      tier: localMatch.row.tier as TierId,
      score: localMatch.row.score,
      matchedCanonical: localMatch.row.canonical,
      wasFuzzy: localMatch.wasFuzzy,
    };
  }

  // Instant miss without blocking on synchronous Gemini network calls!
  return { tier: "miss", score: 0, matchedCanonical: null, wasFuzzy: false };
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const authUser = await getAuthenticatedUser();
  if (!authUser) {
    return NextResponse.json(
      { error: "Sign in with Google to play Unlimited Mode." },
      { status: 401 }
    );
  }
  const playerId = authUser.userId;

  // Rate limit: 15 checks per minute per user (3x auto-jail)
  const rl = await checkRateLimit("unlimited_check_answer", `${ip}:${playerId}`, {
    limit: 15,
    windowSec: 60,
    jailMultiplier: 3,
  });
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const body = (await req.json()) as {
    runId?: string;
    promptId?: string;
    answer?: string;
    confirmCorrections?: boolean;
    isTimeout?: boolean;
  };

  if (!body.runId || !body.promptId) {
    return NextResponse.json(
      { error: "runId and promptId are required." },
      { status: 400 }
    );
  }

  const sessionRows = await db
    .select()
    .from(unlimitedSessions)
    .where(
      and(
        eq(unlimitedSessions.runId, body.runId),
        eq(unlimitedSessions.playerId, playerId)
      )
    )
    .limit(1);

  const session = sessionRows[0];

  if (!session || session.status !== "active") {
    return NextResponse.json(
      { error: "Active unlimited session not found." },
      { status: 404 }
    );
  }

  const gamePrompts = await db
    .select()
    .from(unlimitedPrompts)
    .where(eq(unlimitedPrompts.gameId, session.gameId))
    .orderBy(asc(unlimitedPrompts.roundIndex));

  const currentPrompt = gamePrompts[session.currentRound];
  if (!currentPrompt || currentPrompt.id !== body.promptId) {
    return NextResponse.json(
      { error: "Prompt does not match current round." },
      { status: 409 }
    );
  }

  const now = Date.now();

  // Sub-second bot protection: physically impossible human typist check
  if (session.roundStartedAt && now - session.roundStartedAt < 300 && body.answer?.trim()) {
    return NextResponse.json(
      { error: "Submission too fast. Please take a breath." },
      { status: 429 }
    );
  }

  const withinDeadline =
    session.roundExpiresAt === null || now <= session.roundExpiresAt + 1500;
  const rawAnswer = (body.answer ?? "").trim();

  const evalResult =
    withinDeadline && rawAnswer.length > 0
      ? await matchUnlimitedAnswer(
          currentPrompt.id,
          rawAnswer,
          currentPrompt.text,
          currentPrompt.templateKey,
          currentPrompt.paramsJson
        )
      : {
          tier: "miss" as const,
          score: 0,
          matchedCanonical: null,
          wasFuzzy: false,
        };

  const isTimeout = Boolean(body.isTimeout);
  const formattedCanonical = evalResult.matchedCanonical
    ? formatCanonicalAnswer(evalResult.matchedCanonical)
    : null;

  if (
    !isTimeout &&
    body.confirmCorrections &&
    formattedCanonical &&
    evalResult.tier !== "miss" &&
    withinDeadline &&
    shouldConfirmCorrection(rawAnswer, formattedCanonical, evalResult.wasFuzzy)
  ) {
    return NextResponse.json({
      needsConfirmation: true,
      suggestedCanonical: formattedCanonical,
      submittedAnswer: rawAnswer,
    });
  }

  if (!isTimeout && withinDeadline && rawAnswer.length > 0 && evalResult.tier === "miss") {
    return NextResponse.json({
      rejected: true,
      submittedAnswer: rawAnswer,
    });
  }

  const nextRound = session.currentRound + 1;
  const isComplete = nextRound >= gamePrompts.length;
  const nextRoundExpiresAt = isComplete
    ? null
    : now + GAME_CONFIG.DESCENT_COUNTDOWN_MS + GAME_CONFIG.PROMPT_DURATION_MS;
  const newTotalScore = session.totalScore + evalResult.score;

  await db.insert(unlimitedResults).values({
    runId: session.runId,
    promptId: currentPrompt.id,
    roundIndex: session.currentRound,
    submittedAnswer: rawAnswer,
    matchedCanonical: formattedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    submittedAt: now,
  });

  await db
    .update(unlimitedSessions)
    .set({
      currentRound: isComplete ? gamePrompts.length : nextRound,
      status: isComplete ? "completed" : "active",
      roundStartedAt: isComplete ? null : now,
      roundExpiresAt: nextRoundExpiresAt,
      totalScore: newTotalScore,
      completedAt: isComplete ? now : null,
    })
    .where(eq(unlimitedSessions.runId, session.runId));

  // --- BOUNTY EVALUATION HOOK ---
  let bountyCompleted: { title: string; targetValue: number } | null = null;
  let newlyUnlockedCallsigns: string[] = [];

  try {
    const easternDate = getEasternDateKey();
    const bountyState = await getUserBountiesState(playerId, easternDate);
    const uncompleted = bountyState.bounties.filter((b) => !b.isCompleted);

    for (const b of uncompleted) {
      const tmpl = BOUNTY_TEMPLATES[b.templateKey];
      if (!tmpl) continue;

      let newlyFinished = false;
      let newCurrentValue = b.currentValue;

      if (tmpl.kind === "round" && tmpl.checkRound) {
        if (tmpl.checkRound(rawAnswer, evalResult.tier)) {
          newCurrentValue = b.currentValue + 1;
          if (newCurrentValue >= tmpl.targetValue) {
            newlyFinished = true;
          }
        }
      } else if (tmpl.kind === "dive" && tmpl.checkDive && isComplete) {
        // STRICT ROUND 7 COMPLETION GUARD FOR DIVE-LEVEL BOUNTIES
        const allResults = await db
          .select({
            submittedAnswer: unlimitedResults.submittedAnswer,
            tier: unlimitedResults.tier,
            score: unlimitedResults.score,
          })
          .from(unlimitedResults)
          .where(eq(unlimitedResults.runId, session.runId));

        const totalDepth = newTotalScore * GAME_CONFIG.DEPTH_METERS_PER_POINT;
        if (
          tmpl.checkDive(
            allResults as { submittedAnswer: string; tier: TierId; score: number }[],
            newTotalScore,
            totalDepth
          )
        ) {
          newCurrentValue = tmpl.targetValue;
          newlyFinished = true;
        }
      }

      if (newlyFinished || newCurrentValue !== b.currentValue) {
        await db
          .insert(userBountyProgress)
          .values({
            userId: playerId,
            bountyId: b.id,
            date: easternDate,
            currentValue: newCurrentValue,
            isCompleted: newlyFinished ? 1 : 0,
            completedAt: newlyFinished ? now : null,
            isRerolled: b.isRerolled ? 1 : 0,
            overrideTemplateKey: b.isRerolled ? b.templateKey : null,
          })
          .onConflictDoUpdate({
            target: [userBountyProgress.userId, userBountyProgress.bountyId],
            set: {
              currentValue: newCurrentValue,
              isCompleted: newlyFinished ? 1 : 0,
              completedAt: newlyFinished ? now : null,
            },
          });

        if (newlyFinished && !bountyCompleted) {
          bountyCompleted = { title: tmpl.title, targetValue: tmpl.targetValue };
        }
      }
    }

    if (bountyCompleted) {
      newlyUnlockedCallsigns = await checkAndUnlockBountyCallsigns(playerId);
    }
  } catch (err) {
    console.error("Failed to evaluate unlimited bounty:", err);
  }

  return NextResponse.json({
    needsConfirmation: false,
    roundIndex: session.currentRound,
    promptId: currentPrompt.id,
    submittedAnswer: rawAnswer,
    matchedCanonical: evalResult.matchedCanonical,
    tier: evalResult.tier,
    score: evalResult.score,
    totalScore: newTotalScore,
    currentRound: isComplete ? gamePrompts.length : nextRound,
    roundExpiresAt: nextRoundExpiresAt,
    completed: isComplete,
    bountyCompleted,
    newlyUnlockedCallsigns,
  });
}
