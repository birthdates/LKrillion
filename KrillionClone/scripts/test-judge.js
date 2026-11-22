/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.dirname(__dirname);
if (!fs.existsSync(path.join(process.cwd(), "tsconfig.json"))) {
  process.chdir(projectRoot);
}

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "test";
}

require("tsx/cjs");

const {
  JUDGE_MODEL_CASCADE,
  JUDGE_TIMEOUT_MS,
  judgeAnswerWithGemini,
  judgeAnswerWithGeminiDetailed,
} = require("@/lib/ai/gemini-judge");
const { TIERS } = require("@/lib/game/constants");
const { formatCanonicalAnswer } = require("@/lib/game/normalize");

function loadDotEnvKeyIfNeeded() {
  if (process.env.GEMINI_API_KEY) return;
  const envLocalPath = path.join(projectRoot, ".env.local");
  if (!fs.existsSync(envLocalPath)) return;
  const content = fs.readFileSync(envLocalPath, "utf8");
  const match = content.match(/^GEMINI_API_KEY=["']?([^"'\r\n]+)["']?/m);
  if (match) {
    process.env.GEMINI_API_KEY = match[1].trim();
  }
}

async function runOfflineTests() {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.GEMINI_API_KEY;

  try {
    assert.deepEqual(
      [...JUDGE_MODEL_CASCADE],
      ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-3.8-flash"],
      "JUDGE_MODEL_CASCADE must match required fallback order"
    );
    assert.equal(JUDGE_TIMEOUT_MS, 1800, "JUDGE_TIMEOUT_MS must be 1800ms");

    // 1. Missing API key returns error without calling fetch
    delete process.env.GEMINI_API_KEY;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls++;
      throw new Error("Should not be called without API key");
    };
    const missingKeyRes = await judgeAnswerWithGeminiDetailed(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.equal(missingKeyRes.status, "error");
    assert.equal(fetchCalls, 0);

    // 2. Model cascade + JSON mode + responseSchema + 1800ms AbortSignal + "yuto horigome"
    process.env.GEMINI_API_KEY = "test-offline-judge-key";
    const requestedUrls = [];
    const capturedConfigs = [];
    let capturedSignal = null;

    globalThis.fetch = async (url, init) => {
      requestedUrls.push(String(url));
      capturedSignal = init && init.signal ? init.signal : null;
      const body = JSON.parse(String(init.body));
      capturedConfigs.push(body.generationConfig);

      const attempt = requestedUrls.length;
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: { code: 404 } }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (attempt === 2) {
        return new Response(JSON.stringify({ error: { code: 503 } }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      valid: true,
                      canonical: "Yuto Horigome",
                      tier: "schooler",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const cascadeRes = await judgeAnswerWithGeminiDetailed(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.deepEqual(cascadeRes, {
      status: "valid",
      canonical: "Yuto Horigome",
      tier: "schooler",
    });
    assert.equal(requestedUrls.length, 3);
    assert.ok(requestedUrls[0].includes("/models/gemini-flash-lite-latest:generateContent"));
    assert.ok(requestedUrls[1].includes("/models/gemini-3.5-flash-lite:generateContent"));
    assert.ok(requestedUrls[2].includes("/models/gemini-3.8-flash:generateContent"));
    assert.ok(capturedSignal instanceof AbortSignal, "Request must include AbortSignal");

    const cfg = capturedConfigs[0];
    assert.equal(cfg.responseMimeType, "application/json");
    assert.ok(cfg.maxOutputTokens >= 256, "maxOutputTokens must be >= 256");
    assert.equal(cfg.responseSchema.type, "OBJECT");
    assert.equal(cfg.responseSchema.additionalProperties, undefined);
    assert.deepEqual(cfg.responseSchema.required, ["valid", "canonical", "tier"]);
    assert.equal(TIERS[cascadeRes.tier].score, 30);
    assert.equal(formatCanonicalAnswer(cascadeRes.canonical), "Yuto Horigome");

    // 3. Explicit invalid rejection stops immediately on model 1 (no cascade)
    let invalidFetchCount = 0;
    globalThis.fetch = async () => {
      invalidFetchCount++;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      valid: false,
                      canonical: "",
                      tier: "deepcut",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const invalidDetailed = await judgeAnswerWithGeminiDetailed(
      "Olympic Gold Medalists",
      "not an olympian"
    );
    assert.deepEqual(invalidDetailed, { status: "invalid" });
    assert.equal(invalidFetchCount, 1, "Explicit valid:false must not cascade");

    const invalidCompat = await judgeAnswerWithGemini(
      "Olympic Gold Medalists",
      "not an olympian"
    );
    assert.deepEqual(invalidCompat, {
      valid: false,
      canonical: "",
      tier: "deepcut",
    });

    // 4. Timeout/abort across cascade yields transient error (null in compat wrapper)
    let timeoutFetchCount = 0;
    globalThis.fetch = async (_url, init) => {
      timeoutFetchCount++;
      assert.ok(init && init.signal instanceof AbortSignal);
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    };
    const timeoutDetailed = await judgeAnswerWithGeminiDetailed(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.equal(timeoutDetailed.status, "error");
    assert.equal(timeoutFetchCount, 3);

    const timeoutCompat = await judgeAnswerWithGemini(
      "Olympic Gold Medalists",
      "yuto horigome"
    );
    assert.equal(timeoutCompat, null);

    console.log(
      "[test-judge] Offline verification passed (cascade, 1800ms AbortSignal, JSON responseSchema, Yuto Horigome, invalid vs error distinction)."
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
  }
}

async function runLiveCheck() {
  loadDotEnvKeyIfNeeded();
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("--live specified but GEMINI_API_KEY is not configured");
  }
  const validRes = await judgeAnswerWithGeminiDetailed(
    "Olympic Gold Medalists",
    "yuto horigome"
  );
  console.log("[test-judge --live] yuto horigome =>", validRes);
  assert.equal(validRes.status, "valid");

  const invalidRes = await judgeAnswerWithGeminiDetailed(
    "Olympic Gold Medalists",
    "zzzzqwxznotarealperson"
  );
  console.log("[test-judge --live] zzzzqwxznotarealperson =>", invalidRes);
  assert.equal(invalidRes.status, "invalid");
}

async function main() {
  await runOfflineTests();
  if (process.argv.includes("--live")) {
    await runLiveCheck();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("[test-judge] FAILED:", err);
  process.exit(1);
});
