import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildRefWikidataRecord,
  createHttpClient,
  dedupeByKey,
  deduplicateWikidataRecords,
  fetchWithRetry,
  parseAniListMedia,
  parsePokeApiSpeciesList,
  parseRetryAfterMs,
  parseSyncCliArgs,
  parseWikidataBindings,
  runDatasetSync,
  type DatasetWriter,
  type FetchLike,
  type RefWikidataRecord,
} from "@/lib/datasets";
import {
  buildRevealExamplesFromRows,
  normalizeWikidataCategory,
  tierFromPercentile,
} from "@/lib/ai/dataset-matcher";
import {
  formatAvailableDatasetInstructions,
  stripMarkdownJsonFences,
} from "@/lib/ai/gemini-generator";
import { normalizeAnswer } from "@/lib/game/normalize";

async function runTests() {
  console.log("🧪 Running M3 Datasets Sync & Runtime Integration tests...");

  // 1. CLI Argument Parsing
  assert.deepStrictEqual(parseSyncCliArgs([]), {
    only: "all",
    categories: undefined,
    dryRun: false,
    continueOnError: true,
  });

  assert.deepStrictEqual(
    parseSyncCliArgs([
      "--only=wikidata",
      "--dry-run",
      "--category=dog_breed,anime,olympic_gold_medalist",
    ]),
    {
      only: "wikidata",
      categories: ["dog_breed", "anime", "olympic_gold_medalist"],
      dryRun: true,
      continueOnError: true,
    }
  );

  assert.throws(
    () => parseSyncCliArgs(["--only=unknown"]),
    /Invalid --only value/
  );
  assert.throws(
    () => parseSyncCliArgs(["--bogus-flag"]),
    /Unknown CLI flag/
  );
  console.log("✓ CLI argument parsing verified");

  // 2. WDQS, AniList, PokéAPI Parsing & Normalization
  const recValid = buildRefWikidataRecord({
    category: "dog_breed",
    externalId: "Q123",
    label: "  Bichon Frisé  ",
    aliases: ["Bichon Frise", "bichon frisé", "Bichon Tenerife", "Q999", "  "],
    sitelinks: 42.6,
  });
  assert.ok(recValid, "Expected valid record");
  assert.equal(recValid.id, "dog_breed:Q123");
  assert.equal(recValid.label, "Bichon Frisé");
  assert.equal(recValid.normalized, "bichon frise");
  assert.equal(recValid.sitelinks, 43);
  const parsedAliases = JSON.parse(recValid.aliasesJson) as string[];
  assert.deepStrictEqual(parsedAliases, ["Bichon Tenerife"]);

  assert.equal(
    buildRefWikidataRecord({
      category: "olympic_gold_medalist",
      externalId: "Q1426",
      label: "Q1426",
      sitelinks: 100,
    }),
    null,
    "Bare QID labels must be rejected"
  );

  const wdRecords = parseWikidataBindings("chemical_element", [
    {
      item: { value: "http://www.wikidata.org/entity/Q623" },
      itemLabel: { value: "Carbon" },
      symbol: { value: "C" },
      sitelinks: { value: "160" },
    },
    {
      item: { value: "http://www.wikidata.org/entity/Q623" },
      itemLabel: { value: "Carbon" },
      altLabel: { value: "The Carbon | Graphite | C" },
      sitelinks: { value: "165" },
    },
    {
      item: { value: "http://www.wikidata.org/entity/Q999999" },
      itemLabel: { value: "Q999999" },
      sitelinks: { value: "50" },
    },
  ]);
  assert.equal(wdRecords.length, 1);
  assert.equal(wdRecords[0].id, "chemical_element:Q623");
  assert.equal(wdRecords[0].sitelinks, 165);
  // "The Carbon" normalizes to "carbon" (same as label) and is deduplicated automatically
  assert.deepStrictEqual(JSON.parse(wdRecords[0].aliasesJson), ["C", "Graphite"]);

  const articleRec = buildRefWikidataRecord({
    category: "musical_artist",
    externalId: "Q1299",
    label: "The Beatles",
    aliases: ["Beatles", "The Fab Four"],
    sitelinks: 250,
  });
  assert.ok(articleRec);
  assert.equal(articleRec.normalized, "beatles");
  assert.deepStrictEqual(JSON.parse(articleRec.aliasesJson), ["The Fab Four"]);

  const aniRecords = parseAniListMedia([
    {
      id: 16498,
      title: { english: "Attack on Titan", romaji: "Shingeki no Kyojin" },
      synonyms: ["AoT", "Attack on Titan"],
      popularity: 850000,
    },
    {
      id: 21,
      title: { english: null, romaji: "ONE PIECE" },
      synonyms: [],
      popularity: 640000,
    },
  ]);
  assert.equal(aniRecords.length, 2);
  assert.equal(aniRecords[0].id, "anime:al_16498");
  assert.equal(aniRecords[0].sitelinks, 850);
  assert.deepStrictEqual(JSON.parse(aniRecords[0].aliasesJson), [
    "Shingeki no Kyojin",
    "AoT",
  ]);
  assert.equal(aniRecords[1].label, "ONE PIECE");
  assert.equal(aniRecords[1].normalized, "one piece");

  const pokeRecords = parsePokeApiSpeciesList([
    { name: "pikachu", url: "https://pokeapi.co/api/v2/pokemon-species/25/" },
    { name: "mr-mime", url: "https://pokeapi.co/api/v2/pokemon-species/122/" },
    { name: "nidoran-f", url: "https://pokeapi.co/api/v2/pokemon-species/29/" },
  ]);
  assert.equal(pokeRecords.length, 3);
  assert.equal(pokeRecords[0].label, "Pikachu");
  assert.equal(pokeRecords[0].id, "pokemon:25");
  const mrMime = pokeRecords.find((p) => p.id === "pokemon:122");
  assert.ok(mrMime);
  assert.equal(mrMime.label, "Mr. Mime");
  assert.equal(mrMime.normalized, "mr mime");
  console.log("✓ WDQS, AniList, PokéAPI parsing & normalization verified");

  // 3. Batch Deduplication (prevents Postgres ON CONFLICT duplicate key error)
  const duped: RefWikidataRecord[] = [
    {
      id: "olympic_gold_medalist:Q66363755",
      category: "olympic_gold_medalist",
      label: "Yuto Horigome",
      normalized: normalizeAnswer("Yuto Horigome"),
      aliasesJson: "[]",
      sitelinks: 25,
    },
    {
      id: "olympic_gold_medalist:Q66363755",
      category: "olympic_gold_medalist",
      label: "Yuto Horigome",
      normalized: normalizeAnswer("Yuto Horigome"),
      aliasesJson: JSON.stringify(["Horigome"]),
      sitelinks: 30,
    },
  ];
  const dedupedWikidata = deduplicateWikidataRecords(duped);
  assert.equal(dedupedWikidata.length, 1);
  assert.equal(dedupedWikidata[0].sitelinks, 30);
  assert.deepStrictEqual(JSON.parse(dedupedWikidata[0].aliasesJson), ["Horigome"]);

  const batchDeduped = dedupeByKey(duped, (r) => r.id);
  assert.equal(batchDeduped.length, 1);
  console.log("✓ Batch primary-key deduplication verified");

  // 4. HTTP Client Retry / Backoff / Retry-After / User-Agent
  let attempts = 0;
  let capturedUserAgent = "";
  const sleepDurations: number[] = [];
  const retryFetch: FetchLike = async (_url, init) => {
    attempts++;
    const headers = new Headers(init?.headers);
    capturedUserAgent = headers.get("user-agent") ?? "";
    if (attempts === 1) {
      return new Response("Rate limited", {
        status: 429,
        headers: { "Retry-After": "1" },
      });
    }
    if (attempts === 2) {
      return new Response("Busy", { status: 503 });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const resOk = await fetchWithRetry(
    "https://query.wikidata.org/sparql?format=json",
    {},
    {
      maxRetries: 3,
      baseDelayMs: 50,
      minHostIntervalMs: 1500,
      fetchImpl: retryFetch,
      sleepImpl: async (ms) => {
        sleepDurations.push(ms);
      },
      nowImpl: () => 1_000_000,
    }
  );
  assert.equal(resOk.status, 200);
  assert.equal(attempts, 3);
  assert.ok(capturedUserAgent.includes("LKrillionDatasetSync"));
  assert.ok(sleepDurations.includes(1000), "Expected Retry-After: 1 -> 1000ms sleep");

  // Bounded retries on persistent 504 timeout
  let failAttempts = 0;
  const always504: FetchLike = async () => {
    failAttempts++;
    return new Response("Gateway Timeout", { status: 504 });
  };
  await assert.rejects(
    () =>
      fetchWithRetry(
        "https://query.wikidata.org/sparql",
        {},
        {
          maxRetries: 2,
          baseDelayMs: 10,
          minHostIntervalMs: 0,
          fetchImpl: always504,
          sleepImpl: async () => {},
        }
      ),
    /HTTP 504/
  );
  assert.equal(failAttempts, 3);
  assert.equal(parseRetryAfterMs("-5", 1_000_000), null);
  assert.equal(parseRetryAfterMs("0", 1_000_000), 0);
  console.log("✓ HTTP client Retry-After, User-Agent, and bounded retry verified");

  // 5. Fallback Resilience on Timeouts + Dry-Run Zero-DB-Write Guarantee
  const timeoutFetch: FetchLike = async () => {
    throw new Error("Simulated network timeout");
  };

  let writeCalls = 0;
  const spyWriter: DatasetWriter = {
    async upsertPlaces() {
      writeCalls++;
      return 0;
    },
    async upsertMovies() {
      writeCalls++;
      return 0;
    },
    async upsertWikidata() {
      writeCalls++;
      return 0;
    },
  };

  const drySummary = await runDatasetSync(
    {
      only: "wikidata",
      categories: ["chemical_element", "olympic_gold_medalist"],
      dryRun: true,
      continueOnError: true,
    },
    {
      client: createHttpClient({
        maxRetries: 1,
        baseDelayMs: 0,
        minHostIntervalMs: 0,
        fetchImpl: timeoutFetch,
        sleepImpl: async () => {},
      }),
      writer: spyWriter,
      logger: () => {},
    }
  );

  assert.equal(writeCalls, 0, "--dry-run must perform zero DB writes");
  assert.equal(drySummary.dryRun, true);
  assert.equal(drySummary.wikidata.length, 2);
  assert.equal(drySummary.wikidata[0].usedFallback, true);
  assert.equal(drySummary.wikidata[0].valid, 118);
  assert.equal(drySummary.wikidata[0].upserted, 0);
  assert.equal(drySummary.wikidata[1].usedFallback, true);
  assert.ok(drySummary.wikidata[1].valid >= 25);

  // Non-dry-run with mocked writer persists deduplicated records
  let writtenRecords: RefWikidataRecord[] = [];
  const captureWriter: DatasetWriter = {
    async upsertPlaces() {
      return 0;
    },
    async upsertMovies() {
      return 0;
    },
    async upsertWikidata(recs) {
      writtenRecords = recs;
      return recs.length;
    },
  };

  const liveMockSummary = await runDatasetSync(
    {
      only: "wikidata",
      categories: ["olympic_gold_medalist"],
      dryRun: false,
      continueOnError: true,
    },
    {
      client: createHttpClient({
        maxRetries: 0,
        baseDelayMs: 0,
        minHostIntervalMs: 0,
        fetchImpl: timeoutFetch,
        sleepImpl: async () => {},
      }),
      writer: captureWriter,
      logger: () => {},
    }
  );
  assert.equal(liveMockSummary.wikidata[0].upserted, writtenRecords.length);
  assert.ok(
    writtenRecords.some((r) => r.normalized === "yuto horigome"),
    "Fallback olympic_gold_medalist set must include Yuto Horigome"
  );

  // When places throws during only: "all" with continueOnError: true, movies and wikidata still run
  const placesFailSummary = await runDatasetSync(
    {
      only: "all",
      categories: ["chemical_element"],
      dryRun: true,
      continueOnError: true,
    },
    {
      client: createHttpClient({
        maxRetries: 0,
        baseDelayMs: 0,
        minHostIntervalMs: 0,
        fetchImpl: timeoutFetch,
        sleepImpl: async () => {},
      }),
      writer: spyWriter,
      logger: () => {},
    }
  );
  assert.equal(placesFailSummary.places.skipped, false);
  assert.equal(placesFailSummary.places.countries, 0);
  assert.ok(
    typeof placesFailSummary.places.error === "string" &&
      placesFailSummary.places.error.includes("Simulated network timeout"),
    "Expected places.error to capture network failure message"
  );
  assert.equal(placesFailSummary.movies.skipped, false);
  assert.ok(placesFailSummary.movies.count > 0);
  assert.equal(placesFailSummary.wikidata.length, 1);
  assert.equal(placesFailSummary.wikidata[0].category, "chemical_element");

  await assert.rejects(
    () =>
      runDatasetSync(
        {
          only: "all",
          categories: ["chemical_element"],
          dryRun: true,
          continueOnError: false,
        },
        {
          client: createHttpClient({
            maxRetries: 0,
            baseDelayMs: 0,
            minHostIntervalMs: 0,
            fetchImpl: timeoutFetch,
            sleepImpl: async () => {},
          }),
          writer: spyWriter,
          logger: () => {},
        }
      ),
    /Simulated network timeout/
  );
  console.log("✓ Fallback resilience & --dry-run zero-DB-write guarantee verified");

  // 6. dataset-matcher Category Normalization & Reveal Bucketing Alignment
  assert.equal(normalizeWikidataCategory("Olympic Gold Medalists"), "olympic_gold_medalist");
  assert.equal(normalizeWikidataCategory("dog-breeds"), "dog_breed");
  assert.equal(normalizeWikidataCategory("Periodic Elements"), "chemical_element");
  assert.equal(normalizeWikidataCategory("musical instruments"), "instrument");
  assert.equal(normalizeWikidataCategory("anime_series"), "anime");
  assert.equal(normalizeWikidataCategory("constellations"), "constellation");

  // Verify buildRevealExamplesFromRows aligns strictly with tierFromPercentile for N=12 & N=100
  const smallRows = Array.from({ length: 12 }, (_, i) => ({
    canonical: `Small Item ${i}`,
  }));
  const smallReveal = buildRevealExamplesFromRows(smallRows);
  assert.deepStrictEqual(
    smallReveal.plankton.map((x) => x.canonical),
    ["Small Item 0"]
  );
  assert.deepStrictEqual(
    smallReveal.krillionGems.map((x) => x.canonical),
    ["Small Item 11"]
  );
  for (const bucket of [
    ...smallReveal.plankton,
    ...smallReveal.schooler,
    ...smallReveal.rare,
    ...smallReveal.deepCuts,
    ...smallReveal.krillionGems,
  ]) {
    const idx = Number(bucket.canonical.replace("Small Item ", ""));
    assert.equal(
      bucket.tier,
      tierFromPercentile(idx, 12),
      `Mismatch for ${bucket.canonical}`
    );
  }

  const largeRows = Array.from({ length: 100 }, (_, i) => ({
    canonical: `Large Item ${i}`,
  }));
  const largeReveal = buildRevealExamplesFromRows(largeRows);
  assert.ok(largeReveal.plankton.length >= 1 && largeReveal.plankton.length <= 5);
  assert.ok(largeReveal.schooler.length === 5);
  assert.ok(largeReveal.rare.length === 5);
  assert.ok(largeReveal.deepCuts.length === 5);
  assert.ok(largeReveal.krillionGems.length === 1);
  console.log("✓ dataset-matcher normalization & tierFromPercentile bucketing verified");

  // 7. gemini-generator Dynamic Instructions, Fence Stripping & Deprecated Model Removal
  const guide = formatAvailableDatasetInstructions({
    moviesTotal: 158,
    placesTotal: 499,
    wikidataCategories: [
      { category: "olympic_gold_medalist", total: 1500 },
      { category: "chemical_element", total: 118 },
      { category: "pokemon", total: 1025 },
      { category: "empty_cat", total: 0 },
    ],
  });
  assert.ok(guide.includes('"olympic_gold_medalist"'));
  assert.ok(guide.includes('"chemical_element"'));
  assert.ok(guide.includes('"pokemon"'));
  assert.ok(!guide.includes('"empty_cat"'));
  assert.ok(guide.includes("65-85"));
  assert.ok(!guide.includes("40-60"));

  const emptyGuide = formatAvailableDatasetInstructions({
    moviesTotal: 0,
    placesTotal: 0,
    wikidataCategories: [],
  });
  assert.ok(emptyGuide.includes("No local reference datasets are synced yet"));

  assert.deepStrictEqual(
    JSON.parse(stripMarkdownJsonFences('```json\n{"ok":true}\n```')),
    { ok: true }
  );

  const generatorSource = fs.readFileSync(
    path.join(process.cwd(), "src/lib/ai/gemini-generator.ts"),
    "utf-8"
  );
  assert.ok(
    !generatorSource.includes("gemini-2.5-flash"),
    "gemini-generator.ts must not contain deprecated gemini-2.5-flash"
  );
  assert.ok(
    generatorSource.includes("gemini-flash-lite-latest"),
    "gemini-generator.ts must include gemini-flash-lite-latest"
  );
  console.log("✓ gemini-generator dynamic instructions & model cascade verified");

  console.log("\n✅ All M3 Datasets Sync & Integration tests passed!");
}

runTests().catch((err) => {
  console.error("❌ Test failure:", err);
  process.exit(1);
});
