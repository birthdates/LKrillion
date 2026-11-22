import assert from "node:assert/strict";
import {
  JUDGE_MODEL_CASCADE,
  JUDGE_TIMEOUT_MS,
  judgeAnswerWithGemini,
  judgeAnswerWithGeminiDetailed,
} from "@/lib/ai/gemini-judge";
import {
  DEFAULT_NEGATIVE_CACHE_MAX_ENTRIES,
  DEFAULT_NEGATIVE_CACHE_TTL_MS,
  NegativeMissCache,
  clearNegativeMissCache,
  getNegativeCacheSize,
  isNegativeCached,
  recordNegativeMiss,
} from "@/lib/cache/negative-cache";
import { TIERS } from "@/lib/game/constants";
import {
  AnswerBankRow,
  clearPromptAnswerCache,
  clearUnlimitedAnswerCache,
  getPromptAnswerBank,
  getUnlimitedAnswerBank,
  matchPromptAnswer,
  matchUnlimitedAnswer,
  seedPromptAnswerCache,
  seedUnlimitedAnswerCache,
} from "@/lib/game/dive-engine";
import {
  formatCanonicalAnswer,
  shouldConfirmCorrection,
} from "@/lib/game/normalize";

function makeGeminiJsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(payload) }],
          },
        },
      ],
    }),
    {
      status,
      headers: { "Content-Type": "application/json" },
    }
  );
}

function makeSeedRow(
  promptId: string,
  canonical: string,
  normalized: string,
  tier: keyof typeof TIERS,
  id = 1
): AnswerBankRow {
  return {
    id,
    promptId,
    canonical,
    normalized,
    aliasesJson: "[]",
    tier,
    score: TIERS[tier].score,
  };
}

async function runTests() {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.GEMINI_API_KEY;

  try {
    console.log("🧪 Running Judge, Memoization & Negative Cache test suite...");

    // ------------------------------------------------------------------------
    // 1. Model cascade, responseSchema, JSON mode & 1800ms timeout
    // ------------------------------------------------------------------------
    assert.deepEqual(
      [...JUDGE_MODEL_CASCADE],
      ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-3.8-flash"]
    );
    assert.equal(JUDGE_TIMEOUT_MS, 1800);

    process.env.GEMINI_API_KEY = "test-key";
    const urlsCalled: string[] = [];
    const capturedConfigs: Record<string, unknown>[] = [];
    let observedSignal: AbortSignal | undefined;

    globalThis.fetch = async (input, init) => {
      urlsCalled.push(String(input));
      observedSignal = init?.signal ?? undefined;
      const parsedBody = JSON.parse(String(init?.body)) as {
        generationConfig: Record<string, unknown>;
      };
      capturedConfigs.push(parsedBody.generationConfig);

      if (urlsCalled.length === 1) {
        return new Response("Not Found", { status: 404 });
      }
      if (urlsCalled.length === 2) {
        return new Response("Unavailable", { status: 503 });
      }
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Yuto Horigome",
        tier: "schooler",
      });
    };

    const cascadeResult = await judgeAnswerWithGeminiDetailed(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.deepEqual(cascadeResult, {
      status: "valid",
      canonical: "Yuto Horigome",
      tier: "schooler",
    });
    assert.equal(urlsCalled.length, 3);
    assert.ok(urlsCalled[0].includes("gemini-flash-lite-latest:generateContent"));
    assert.ok(urlsCalled[1].includes("gemini-3.5-flash-lite:generateContent"));
    assert.ok(urlsCalled[2].includes("gemini-3.8-flash:generateContent"));
    assert.ok(observedSignal instanceof AbortSignal);

    assert.equal(capturedConfigs.length, 3);
    const observedConfig = capturedConfigs[0];
    assert.equal(observedConfig.responseMimeType, "application/json");
    assert.equal(observedConfig.temperature, 0.1);
    assert.ok(
      typeof observedConfig.maxOutputTokens === "number" &&
        observedConfig.maxOutputTokens >= 256
    );
    const schema = observedConfig.responseSchema as Record<string, unknown>;
    assert.equal(schema.type, "OBJECT");
    assert.equal(schema.additionalProperties, undefined);
    assert.equal(schema.$schema, undefined);
    assert.deepEqual(schema.required, ["valid", "canonical", "tier"]);

    // ------------------------------------------------------------------------
    // 2. Transient errors (timeout, HTTP 500, malformed JSON, missing key) do NOT poison negative cache
    // ------------------------------------------------------------------------
    clearPromptAnswerCache();
    clearNegativeMissCache();
    const transientPromptId = "test:transient:p1";
    seedPromptAnswerCache(transientPromptId, [
      makeSeedRow(transientPromptId, "Simone Biles", "simone biles", "plankton", 10),
    ]);

    let transientCalls = 0;
    globalThis.fetch = async (_input, init) => {
      transientCalls++;
      assert.ok(init?.signal instanceof AbortSignal);
      if (transientCalls <= 3) {
        const err = new Error("Aborted at 1800ms timeout");
        err.name = "TimeoutError";
        throw err;
      }
      if (transientCalls <= 6) {
        return new Response("{malformed json", { status: 200 });
      }
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Yuto Horigome",
        tier: "schooler",
      });
    };

    const timeoutMiss = await matchPromptAnswer(
      transientPromptId,
      "yuto horigome",
      "Olympic Gold Medalists",
      null,
      null,
      {
        persistMemoizedAnswer: async (e) => ({
          id: 99,
          promptId: e.promptId,
          canonical: e.canonical,
          normalized: e.normalized,
          aliasesJson: e.aliasesJson,
          tier: e.tier,
          score: e.score,
        }),
      }
    );
    assert.equal(timeoutMiss.tier, "miss");
    assert.equal(isNegativeCached(transientPromptId, "yuto horigome"), false);

    // Malformed JSON across all 3 models still does NOT poison negative cache
    const malformedMiss = await matchPromptAnswer(
      transientPromptId,
      "yuto horigome",
      "Olympic Gold Medalists"
    );
    assert.equal(malformedMiss.tier, "miss");
    assert.equal(isNegativeCached(transientPromptId, "yuto horigome"), false);

    // Missing API key also does NOT poison negative cache
    delete process.env.GEMINI_API_KEY;
    const compatMissingKey = await judgeAnswerWithGemini(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.equal(compatMissingKey, null);
    assert.equal(isNegativeCached(transientPromptId, "yuto horigome"), false);

    // Once Gemini recovers, the exact same guess succeeds
    process.env.GEMINI_API_KEY = "test-key";
    let persistedCountAfterRecovery = 0;
    const recoveredHit = await matchPromptAnswer(
      transientPromptId,
      "yuto horigome",
      "Olympic Gold Medalists",
      null,
      null,
      {
        persistMemoizedAnswer: async (e) => {
          persistedCountAfterRecovery++;
          return {
            id: 100,
            promptId: e.promptId,
            canonical: e.canonical,
            normalized: e.normalized,
            aliasesJson: e.aliasesJson,
            tier: e.tier,
            score: e.score,
          };
        },
      }
    );
    assert.equal(recoveredHit.tier, "schooler");
    assert.equal(recoveredHit.score, TIERS.schooler.score);
    assert.equal(recoveredHit.matchedCanonical, "Yuto Horigome");
    assert.equal(persistedCountAfterRecovery, 1);

    // ------------------------------------------------------------------------
    // 3. "yuto horigome" Living Answer Bank memoization + 0-LLM 2nd hit
    // ------------------------------------------------------------------------
    clearPromptAnswerCache();
    clearNegativeMissCache();
    const memoPromptId = "test:memo:p2";
    seedPromptAnswerCache(memoPromptId, [
      makeSeedRow(memoPromptId, "Michael Phelps", "michael phelps", "plankton", 1),
    ]);

    let memoFetchCount = 0;
    let memoPersistCount = 0;
    let nextRowId = 200;
    globalThis.fetch = async () => {
      memoFetchCount++;
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Yuto Horigome",
        tier: "schooler",
      });
    };

    const persistStub = async (entry: {
      promptId: string;
      canonical: string;
      normalized: string;
      aliases: string[];
      aliasesJson: string;
      tier: Exclude<keyof typeof TIERS, never>;
      score: number;
    }): Promise<AnswerBankRow> => {
      memoPersistCount++;
      return {
        id: nextRowId++,
        promptId: entry.promptId,
        canonical: entry.canonical,
        normalized: entry.normalized,
        aliasesJson: entry.aliasesJson,
        tier: entry.tier,
        score: entry.score,
        parsedAliases: entry.aliases,
      };
    };

    const firstHit = await matchPromptAnswer(
      memoPromptId,
      "yuto horigome",
      "Olympic Gold Medalists",
      null,
      null,
      { persistMemoizedAnswer: persistStub }
    );
    assert.equal(firstHit.tier, "schooler");
    assert.equal(firstHit.score, 30);
    assert.equal(firstHit.matchedCanonical, "Yuto Horigome");
    assert.equal(firstHit.wasFuzzy, false);
    assert.equal(memoFetchCount, 1);
    assert.equal(memoPersistCount, 1);

    const bankSnapshot = getPromptAnswerBank(memoPromptId);
    assert.ok(bankSnapshot);
    assert.equal(bankSnapshot.rows.length, 2);
    assert.ok(bankSnapshot.exactMap.has("yuto horigome"));

    // Second check with different casing resolves instantaneously from memory (0 LLM calls, 0 inserts)
    const secondHit = await matchPromptAnswer(
      memoPromptId,
      "Yuto Horigome",
      "Olympic Gold Medalists",
      null,
      null,
      { persistMemoizedAnswer: persistStub }
    );
    assert.equal(secondHit.tier, "schooler");
    assert.equal(secondHit.score, 30);
    assert.equal(secondHit.matchedCanonical, "Yuto Horigome");
    assert.equal(memoFetchCount, 1, "Second hit must NOT call Gemini");
    assert.equal(memoPersistCount, 1, "Second hit must NOT re-insert into DB");

    // ------------------------------------------------------------------------
    // 4. Alias memoization (new alias for unlisted & already-banked canonical)
    // ------------------------------------------------------------------------
    clearPromptAnswerCache();
    clearNegativeMissCache();
    const aliasPromptId = "test:alias:p3";
    seedPromptAnswerCache(aliasPromptId, []);

    let aliasFetchCalls = 0;
    let aliasPersistCalls = 0;
    let aliasAppendCalls = 0;
    globalThis.fetch = async () => {
      aliasFetchCalls++;
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Yuto Horigome",
        tier: "schooler",
      });
    };

    const aliasFirst = await matchPromptAnswer(
      aliasPromptId,
      "horigome",
      "Olympic Gold Medalists",
      null,
      null,
      {
        persistMemoizedAnswer: async (e) => {
          aliasPersistCalls++;
          return {
            id: 301,
            promptId: e.promptId,
            canonical: e.canonical,
            normalized: e.normalized,
            aliasesJson: e.aliasesJson,
            tier: e.tier,
            score: e.score,
            parsedAliases: e.aliases,
          };
        },
      }
    );
    assert.equal(aliasFirst.matchedCanonical, "Yuto Horigome");
    assert.equal(aliasFetchCalls, 1);
    assert.equal(aliasPersistCalls, 1);

    const aliasBank = getPromptAnswerBank(aliasPromptId);
    assert.ok(aliasBank);
    assert.ok(aliasBank.exactMap.has("yuto horigome"));
    assert.ok(aliasBank.aliasMap.has("horigome"));

    // Repeat alias resolves locally with 0 LLM calls
    const aliasRepeat = await matchPromptAnswer(
      aliasPromptId,
      "horigome",
      "Olympic Gold Medalists"
    );
    assert.equal(aliasRepeat.matchedCanonical, "Yuto Horigome");
    assert.equal(aliasFetchCalls, 1);

    // Submitting a brand-new alias ("tokyo skate gold") for already-banked "Yuto Horigome" updates aliasMap WITHOUT inserting a duplicate row
    const newAliasForExisting = await matchPromptAnswer(
      aliasPromptId,
      "tokyo skate gold",
      "Olympic Gold Medalists",
      null,
      null,
      {
        persistMemoizedAnswer: async () => {
          aliasPersistCalls++;
          throw new Error("Must not insert duplicate canonical row");
        },
        appendMemoizedAlias: async ({ alias }) => {
          aliasAppendCalls++;
          assert.equal(alias, "tokyo skate gold");
        },
      }
    );
    assert.equal(newAliasForExisting.matchedCanonical, "Yuto Horigome");
    assert.equal(aliasFetchCalls, 2);
    assert.equal(aliasPersistCalls, 1, "Must reuse existing canonical row");
    assert.equal(aliasAppendCalls, 1);
    assert.ok(aliasBank.aliasMap.has("tokyo skate gold"));
    assert.equal(aliasBank.rows.length, 1);

    // Repeat "tokyo skate gold" now hits locally with 0 LLM calls
    await matchPromptAnswer(aliasPromptId, "tokyo skate gold", "Olympic Gold Medalists");
    assert.equal(aliasFetchCalls, 2);

    // ------------------------------------------------------------------------
    // 5. Duplicate-safe + concurrent in-flight deduplication
    // ------------------------------------------------------------------------
    clearPromptAnswerCache();
    clearNegativeMissCache();
    const racePromptId = "test:race:p4";
    seedPromptAnswerCache(racePromptId, []);

    let raceFetchCount = 0;
    let racePersistCount = 0;
    globalThis.fetch = async () => {
      raceFetchCount++;
      await new Promise((r) => setTimeout(r, 25));
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Sky Brown",
        tier: "rare",
      });
    };

    const raceOpts = {
      persistMemoizedAnswer: async (e: {
        promptId: string;
        canonical: string;
        normalized: string;
        aliases: string[];
        aliasesJson: string;
        tier: Exclude<keyof typeof TIERS, never>;
        score: number;
      }): Promise<AnswerBankRow> => {
        racePersistCount++;
        return {
          id: 400 + racePersistCount,
          promptId: e.promptId,
          canonical: e.canonical,
          normalized: e.normalized,
          aliasesJson: e.aliasesJson,
          tier: e.tier,
          score: e.score,
          parsedAliases: e.aliases,
        };
      },
    };

    // Two concurrent identical normalized submissions -> 1 fetch, 1 persist
    const [r1, r2] = await Promise.all([
      matchPromptAnswer(racePromptId, "sky brown", "Olympic Medalists", null, null, raceOpts),
      matchPromptAnswer(racePromptId, "Sky  Brown", "Olympic Medalists", null, null, raceOpts),
    ]);
    assert.equal(r1.matchedCanonical, "Sky Brown");
    assert.equal(r2.matchedCanonical, "Sky Brown");
    assert.equal(r1.score, TIERS.rare.score);
    assert.equal(raceFetchCount, 1);
    assert.equal(racePersistCount, 1);

    // Two concurrent DIFFERENT aliases for the same canonical ("sky", "s brown") -> still 1 persisted row!
    clearPromptAnswerCache(racePromptId);
    seedPromptAnswerCache(racePromptId, []);
    raceFetchCount = 0;
    racePersistCount = 0;
    let raceAppendCount = 0;

    const [a1, a2] = await Promise.all([
      matchPromptAnswer(racePromptId, "sky", "Olympic Medalists", null, null, {
        ...raceOpts,
        appendMemoizedAlias: async () => {
          raceAppendCount++;
        },
      }),
      matchPromptAnswer(racePromptId, "s brown", "Olympic Medalists", null, null, {
        ...raceOpts,
        appendMemoizedAlias: async () => {
          raceAppendCount++;
        },
      }),
    ]);
    assert.equal(a1.matchedCanonical, "Sky Brown");
    assert.equal(a2.matchedCanonical, "Sky Brown");
    assert.equal(racePersistCount, 1, "Must persist only 1 row even across racing aliases");
    assert.equal(raceAppendCount, 1, "Second racing alias must merge into existing row");
    assert.equal(getPromptAnswerBank(racePromptId)?.rows.length, 1);

    // ------------------------------------------------------------------------
    // 6. Negative Miss Cache + promptId:norm isolation + TTL + LRU eviction
    // ------------------------------------------------------------------------
    assert.equal(DEFAULT_NEGATIVE_CACHE_TTL_MS, 3_600_000);
    assert.equal(DEFAULT_NEGATIVE_CACHE_MAX_ENTRIES, 10_000);

    const customNegCache = new NegativeMissCache({
      defaultTtlMs: 50,
      maxEntries: 2,
    });
    customNegCache.set("p1", "foo");
    customNegCache.set("p1", "bar");
    assert.equal(customNegCache.has("p1", "foo"), true); // refreshes "foo" as MRU
    customNegCache.set("p1", "baz"); // evicts "bar" (LRU)
    assert.equal(customNegCache.has("p1", "bar"), false);
    assert.equal(customNegCache.has("p1", "foo"), true);
    assert.equal(customNegCache.has("p1", "baz"), true);

    await new Promise((r) => setTimeout(r, 70));
    assert.equal(customNegCache.has("p1", "foo"), false, "TTL expiry must evict entry");
    assert.equal(customNegCache.size, 0);

    // End-to-end negative cache + promptId isolation
    clearPromptAnswerCache();
    clearNegativeMissCache();
    seedPromptAnswerCache("neg:p1", []);
    seedPromptAnswerCache("neg:p2", []);

    let negFetchCount = 0;
    globalThis.fetch = async () => {
      negFetchCount++;
      return makeGeminiJsonResponse({
        valid: false,
        canonical: "",
        tier: "deepcut",
      });
    };

    const miss1 = await matchPromptAnswer("neg:p1", "asdfgh", "Olympic Gold Medalists");
    assert.equal(miss1.tier, "miss");
    assert.equal(negFetchCount, 1);
    assert.equal(isNegativeCached("neg:p1", "asdfgh"), true);
    assert.equal(isNegativeCached("neg:p2", "asdfgh"), false);

    // Repeat on same promptId -> 0 LLM calls
    const miss2 = await matchPromptAnswer("neg:p1", "ASDFGH!", "Olympic Gold Medalists");
    assert.equal(miss2.tier, "miss");
    assert.equal(negFetchCount, 1);

    // Different promptId -> DOES query LLM (isolated by promptId:normalized)
    const missOtherPrompt = await matchPromptAnswer("neg:p2", "asdfgh", "Fictional Wizards");
    assert.equal(missOtherPrompt.tier, "miss");
    assert.equal(negFetchCount, 2);

    recordNegativeMiss("neg:p3", "temp");
    assert.ok(getNegativeCacheSize() >= 3);
    clearNegativeMissCache("neg:p1");
    assert.equal(isNegativeCached("neg:p1", "asdfgh"), false);
    assert.equal(isNegativeCached("neg:p2", "asdfgh"), true);
    clearNegativeMissCache();
    assert.equal(getNegativeCacheSize(), 0);

    // ------------------------------------------------------------------------
    // 7. Unlimited mode memoization + formatCanonicalAnswer + shouldConfirmCorrection
    // ------------------------------------------------------------------------
    clearUnlimitedAnswerCache();
    clearNegativeMissCache();
    const unlimPromptId = "test:unlimited:p1";
    seedUnlimitedAnswerCache(unlimPromptId, []);

    let unlimFetchCount = 0;
    globalThis.fetch = async () => {
      unlimFetchCount++;
      return makeGeminiJsonResponse({
        valid: true,
        canonical: "Yuto Horigome",
        tier: "schooler",
      });
    };

    // Simulate DB insert failing gracefully -> must still memoize in memory!
    const unlimHit1 = await matchUnlimitedAnswer(
      unlimPromptId,
      "yuto horigome",
      "Olympic Gold Medalists",
      null,
      null,
      {
        persistMemoizedAnswer: async () => {
          throw new Error("Simulated offline DB");
        },
      }
    );
    assert.equal(unlimHit1.tier, "schooler");
    assert.equal(unlimHit1.score, 30);
    assert.equal(unlimHit1.matchedCanonical, "Yuto Horigome");
    assert.equal(unlimFetchCount, 1);
    assert.ok(getUnlimitedAnswerBank(unlimPromptId)?.exactMap.has("yuto horigome"));

    // Second unlimited check hits in-memory bank with 0 LLM calls
    const unlimHit2 = await matchUnlimitedAnswer(
      unlimPromptId,
      "yuto horigome",
      "Olympic Gold Medalists"
    );
    assert.equal(unlimHit2.matchedCanonical, "Yuto Horigome");
    assert.equal(unlimFetchCount, 1);

    // Formatting & confirmation checks
    assert.equal(formatCanonicalAnswer("Yuto Horigome"), "Yuto Horigome");
    assert.equal(formatCanonicalAnswer("Xi Jinping"), "Xi Jinping");
    assert.equal(formatCanonicalAnswer("Spider-Man"), "Spider-Man");
    assert.equal(
      formatCanonicalAnswer("Call of Duty: Black Ops 4"),
      "Call of Duty: Black Ops 4"
    );
    assert.equal(formatCanonicalAnswer("northern pike"), "Northern pike");
    assert.equal(formatCanonicalAnswer("NORTHERN PIKE"), "Northern pike");
    assert.equal(formatCanonicalAnswer("atlantic salmon"), "Atlantic salmon");
    assert.equal(formatCanonicalAnswer("world war xi"), "World war XI");
    assert.equal(
      shouldConfirmCorrection("yuto horigome", "Yuto Horigome", false),
      false
    );
    assert.equal(
      shouldConfirmCorrection("horigome", "Yuto Horigome", false),
      true
    );

    // ------------------------------------------------------------------------
    // 8. Cold-cache concurrent bank-load race regression (Daily & Unlimited)
    // ------------------------------------------------------------------------
    for (const mode of ["daily", "unlimited"] as const) {
      const coldPromptId = "p-cold-race";
      if (mode === "daily") {
        clearPromptAnswerCache(coldPromptId);
      } else {
        clearUnlimitedAnswerCache(coldPromptId);
      }
      clearNegativeMissCache();

      let coldFetchCalls = 0;
      let coldPersistCalls = 0;
      globalThis.fetch = async () => {
        coldFetchCalls++;
        await new Promise((r) => setTimeout(r, 15));
        return makeGeminiJsonResponse({
          valid: true,
          canonical: "Cold Race Winner",
          tier: "rare",
        });
      };

      const coldOpts = {
        persistMemoizedAnswer: async (e: {
          promptId: string;
          canonical: string;
          normalized: string;
          aliases: string[];
          aliasesJson: string;
          tier: Exclude<keyof typeof TIERS, never>;
          score: number;
        }): Promise<AnswerBankRow> => {
          coldPersistCalls++;
          return {
            id: 800 + coldPersistCalls,
            promptId: e.promptId,
            canonical: e.canonical,
            normalized: e.normalized,
            aliasesJson: e.aliasesJson,
            tier: e.tier,
            score: e.score,
            parsedAliases: e.aliases,
          };
        },
      };

      const matcher =
        mode === "daily" ? matchPromptAnswer : matchUnlimitedAnswer;
      const [c1, c2] = await Promise.all([
        matcher(
          coldPromptId,
          "cold race winner",
          "Test prompt",
          null,
          null,
          coldOpts
        ),
        matcher(
          coldPromptId,
          "cold race winner",
          "Test prompt",
          null,
          null,
          coldOpts
        ),
      ]);
      const c3 = await matcher(
        coldPromptId,
        "cold race winner",
        "Test prompt",
        null,
        null,
        coldOpts
      );

      const expectedCold = {
        tier: "rare",
        score: TIERS.rare.score,
        matchedCanonical: "Cold Race Winner",
        wasFuzzy: false,
      };
      assert.deepEqual(c1, expectedCold);
      assert.deepEqual(c2, expectedCold);
      assert.deepEqual(c3, expectedCold);
      assert.equal(
        coldFetchCalls,
        1,
        `${mode} cold-cache concurrent race must call Gemini once`
      );
      assert.equal(
        coldPersistCalls,
        1,
        `${mode} cold-cache concurrent race must persist once`
      );
      const coldBank =
        mode === "daily"
          ? getPromptAnswerBank(coldPromptId)
          : getUnlimitedAnswerBank(coldPromptId);
      assert.equal(
        coldBank?.rows.length,
        1,
        `${mode} cold-cache bank must retain memoized row`
      );
    }

    console.log("✅ All Judge, Memoization & Negative Cache assertions passed!");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    clearPromptAnswerCache();
    clearUnlimitedAnswerCache();
    clearNegativeMissCache();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ judge-memoization.test.ts failed:", err);
    process.exit(1);
  });
