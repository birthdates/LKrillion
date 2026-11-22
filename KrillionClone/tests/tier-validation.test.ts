import assert from "node:assert/strict";
import {
  getPromptGenerationRules,
  validatePromptAnswers,
  PromptCandidate,
  TierAnswer,
} from "@/lib/ai/tier-validator";
import { tierFromPercentile } from "@/lib/ai/dataset-matcher";
import { sampleDailyPillars, ANCHOR_PILLARS } from "@/lib/ai/categories";

function runTests() {
  console.log("=== 1. Testing validatePromptAnswers (Expansive Pool Requirements) ===");

  // Test Case A: Valid Expansive Pool (77 answers, all 6 tiers, 3 Krillion gems, balanced Rares & Deep Cuts)
  const answersA: TierAnswer[] = [];
  for (let i = 1; i <= 10; i++) answersA.push({ canonical: `Plankton Weapon ${i}`, tier: "plankton" });
  for (let i = 1; i <= 8; i++) answersA.push({ canonical: `Too Clever Weapon ${i}`, tier: "tooclever" });
  for (let i = 1; i <= 14; i++) answersA.push({ canonical: `Schooler Weapon ${i}`, tier: "schooler" });
  for (let i = 1; i <= 22; i++) answersA.push({ canonical: `Rare Weapon ${i}`, tier: "rare" });
  for (let i = 1; i <= 20; i++) answersA.push({ canonical: `Deep Cut Weapon ${i}`, tier: "deepcut" });
  for (let i = 1; i <= 3; i++) answersA.push({ canonical: `Krillion Weapon ${i}`, tier: "krillion" });

  const validExpansivePool: PromptCandidate = {
    text: "Name a fictional weapon",
    category: "Pop Culture & Fiction",
    archetype: "expansive",
    answers: answersA,
  };

  const valA = validatePromptAnswers(validExpansivePool);
  console.assert(valA.valid, `Expected validExpansivePool to pass, got: ${valA.reasons.join(", ")}`);
  console.assert(valA.totalValidAnswers === 77, `Expected 77 answers, got ${valA.totalValidAnswers}`);
  console.assert(valA.counts.krillion === 3, "Expected 3 krillion gems");
  console.assert(valA.counts.tooclever === 8, "Expected 8 tooclever answers");
  console.log("✓ Valid Expansive Pool passed (77 answers, full 6-tier coverage, 3 Krillion gems)");

  // Test Case A2: Valid 180-answer Expansive Pool (150–220 target) & Bloated 180-answer rejection
  const answersA2: TierAnswer[] = [
    ...Array.from({ length: 14 }, (_, i) => ({ canonical: `Plankton 180-${i}`, tier: "plankton" as const })),
    ...Array.from({ length: 15 }, (_, i) => ({ canonical: `TooClever 180-${i}`, tier: "tooclever" as const })),
    ...Array.from({ length: 28 }, (_, i) => ({ canonical: `Schooler 180-${i}`, tier: "schooler" as const })),
    ...Array.from({ length: 55 }, (_, i) => ({ canonical: `Rare 180-${i}`, tier: "rare" as const })),
    ...Array.from({ length: 56 }, (_, i) => ({ canonical: `Deepcut 180-${i}`, tier: "deepcut" as const })),
    ...Array.from({ length: 12 }, (_, i) => ({ canonical: `Krillion 180-${i}`, tier: "krillion" as const })),
  ];
  const valid180Pool: PromptCandidate = {
    text: "Name an Olympic Figure Skating singles gold medalist",
    category: "SPORTS • Olympic Figure Skating",
    archetype: "expansive",
    answers: answersA2,
  };
  const valA2 = validatePromptAnswers(valid180Pool);
  assert.equal(valA2.valid, true, `Expected 180-answer pool to pass, got: ${valA2.reasons.join(", ")}`);
  assert.equal(valA2.totalValidAnswers, 180, `Expected 180 answers, got ${valA2.totalValidAnswers}`);
  assert.equal(valA2.counts.schooler, 28, "Expected 28 schooler answers");
  console.log("✓ Valid 180-answer Expansive Pool passed (proportional Schooler cap allows 28/180)");

  const bloated180Pool: PromptCandidate = {
    text: "Name an Olympic Figure Skating singles gold medalist",
    category: "SPORTS • Olympic Figure Skating",
    archetype: "expansive",
    answers: [
      ...Array.from({ length: 10 }, (_, i) => ({ canonical: `Plankton B180-${i}`, tier: "plankton" as const })),
      ...Array.from({ length: 10 }, (_, i) => ({ canonical: `TooClever B180-${i}`, tier: "tooclever" as const })),
      ...Array.from({ length: 60 }, (_, i) => ({ canonical: `Schooler B180-${i}`, tier: "schooler" as const })),
      ...Array.from({ length: 45 }, (_, i) => ({ canonical: `Rare B180-${i}`, tier: "rare" as const })),
      ...Array.from({ length: 45 }, (_, i) => ({ canonical: `Deepcut B180-${i}`, tier: "deepcut" as const })),
      ...Array.from({ length: 10 }, (_, i) => ({ canonical: `Krillion B180-${i}`, tier: "krillion" as const })),
    ],
  };
  const valB3 = validatePromptAnswers(bloated180Pool);
  assert.equal(valB3.valid, false, "Expected bloated 180-answer pool (60 schoolers) to fail");
  assert.ok(
    valB3.reasons.some((r) => r.includes("Schooler tier is bloated")),
    `Expected Schooler tier is bloated reason, got: ${valB3.reasons.join("; ")}`
  );
  console.log("✓ Rejection of bloated 180-answer Schooler pool (60/180) passed");

  const rules = getPromptGenerationRules();
  assert.ok(rules.includes("150"), "Prompt generation rules must include 150");
  assert.ok(rules.includes("220"), "Prompt generation rules must include 220");
  for (const scoreLabel of ["10 pts", "15 pts", "30 pts", "60 pts", "85 pts", "100 pts"]) {
    assert.ok(rules.includes(scoreLabel), `Prompt generation rules must include "${scoreLabel}"`);
  }
  for (const staleLabel of ["65–85", "75 pts", "50 pts", "25 pts"]) {
    assert.ok(!rules.includes(staleLabel), `Prompt generation rules must omit stale "${staleLabel}"`);
  }
  console.log("✓ getPromptGenerationRules() targets 150–220 answers with aligned 10/15/30/60/85/100 pts");

  // Test Case B: Ineligible Expansive Candidate (< 50 answers)
  const tooFewAnswers: PromptCandidate = {
    text: "Name a planet in the solar system",
    category: "Science",
    archetype: "expansive",
    answers: [
      { canonical: "Earth", tier: "plankton" },
      { canonical: "Mars", tier: "plankton" },
      { canonical: "Jupiter", tier: "schooler" },
      { canonical: "Saturn", tier: "schooler" },
      { canonical: "Pluto", tier: "tooclever" },
      { canonical: "Venus", tier: "rare" },
      { canonical: "Neptune", tier: "deepcut" },
      { canonical: "Uranus", tier: "krillion" },
    ],
  };
  const valB = validatePromptAnswers(tooFewAnswers);
  console.assert(!valB.valid, "Expected tooFewAnswers (<50 answers) to be rejected");
  console.assert(
    valB.reasons.some((r) => r.includes("below required minimum of 50")),
    `Expected minimum 50 answers failure reason, got: ${valB.reasons.join("; ")}`
  );
  console.log("✓ Rejection of < 50 answers for expansive prompts passed");

  // Test Case B2: Ineligible Expansive Candidate (Bloated Schooler Pool)
  const bloatedSchoolerPool: PromptCandidate = {
    text: "Name a fictional weapon",
    category: "Pop Culture",
    archetype: "expansive",
    answers: [
      ...Array.from({ length: 6 }, (_, i) => ({ canonical: `Plankton ${i}`, tier: "plankton" as const })),
      ...Array.from({ length: 30 }, (_, i) => ({ canonical: `Schooler ${i}`, tier: "schooler" as const })),
      ...Array.from({ length: 10 }, (_, i) => ({ canonical: `Rare ${i}`, tier: "rare" as const })),
      ...Array.from({ length: 4 }, (_, i) => ({ canonical: `Deepcut ${i}`, tier: "deepcut" as const })),
      ...Array.from({ length: 2 }, (_, i) => ({ canonical: `Krillion ${i}`, tier: "krillion" as const })),
    ],
  };
  const valB2 = validatePromptAnswers(bloatedSchoolerPool);
  console.assert(!valB2.valid, "Expected bloatedSchoolerPool to be rejected");
  console.assert(
    valB2.reasons.some((r) => r.includes("Schooler tier is bloated")),
    `Expected bloated schooler reason, got: ${valB2.reasons.join("; ")}`
  );
  console.log("✓ Rejection of bloated Schooler pool (>18 answers) passed");

  console.log("\n=== 2. Testing validatePromptAnswers (Calibrated Constrained Requirements) ===");

  // Test Case C: Valid Constrained Pool (32 answers: 6 Plankton, 6 Schooler, 6 Too Clever, 6 Rare, 6 Deep Cut, 2 Krillion)
  const answersC: TierAnswer[] = [];
  for (let i = 1; i <= 6; i++) answersC.push({ canonical: `Plankton Country ${i}`, tier: "plankton" });
  for (let i = 1; i <= 6; i++) answersC.push({ canonical: `Schooler Country ${i}`, tier: "schooler" });
  for (let i = 1; i <= 6; i++) answersC.push({ canonical: `Too Clever Country ${i}`, tier: "tooclever" });
  for (let i = 1; i <= 6; i++) answersC.push({ canonical: `Rare Country ${i}`, tier: "rare" });
  for (let i = 1; i <= 6; i++) answersC.push({ canonical: `Deep Cut Country ${i}`, tier: "deepcut" });
  for (let i = 1; i <= 2; i++) answersC.push({ canonical: `Krillion Country ${i}`, tier: "krillion" });

  const validConstrainedPool: PromptCandidate = {
    text: "Name a country or territory with the letter F in its name",
    category: "Wordplay & Geography",
    archetype: "constrained",
    answers: answersC,
  };
  const valC = validatePromptAnswers(validConstrainedPool);
  console.assert(valC.valid, `Expected validConstrainedPool to pass, got: ${valC.reasons.join(", ")}`);
  console.assert(valC.totalValidAnswers === 32, "Expected 32 answers");
  console.assert(valC.counts.plankton === 6, "Expected 6 accessible Plankton streak-keepers");
  console.assert(valC.counts.krillion === 2, "Expected 2 krillion gems");
  console.log("✓ Valid Constrained Pool passed (32 answers, >=5 in Plankton/Schooler/TooClever/Rare/DeepCut + 2 Krillion)");

  // Test Case D: Ineligible Constrained Pool (only 3 Plankton answers - fails streak protection)
  const answersD: TierAnswer[] = [];
  for (let i = 1; i <= 3; i++) answersD.push({ canonical: `Plankton ${i}`, tier: "plankton" }); // only 3!
  for (let i = 1; i <= 6; i++) answersD.push({ canonical: `Schooler ${i}`, tier: "schooler" });
  for (let i = 1; i <= 6; i++) answersD.push({ canonical: `Too Clever ${i}`, tier: "tooclever" });
  for (let i = 1; i <= 6; i++) answersD.push({ canonical: `Rare ${i}`, tier: "rare" });
  for (let i = 1; i <= 6; i++) answersD.push({ canonical: `Deep Cut ${i}`, tier: "deepcut" });
  for (let i = 1; i <= 1; i++) answersD.push({ canonical: `Krillion ${i}`, tier: "krillion" });

  const invalidConstrained: PromptCandidate = {
    text: "Name a constrained prompt with too few plankton",
    category: "Wordplay",
    archetype: "constrained",
    answers: answersD,
  };
  const valD = validatePromptAnswers(invalidConstrained);
  console.assert(!valD.valid, "Expected invalidConstrained to fail");
  console.assert(
    valD.reasons.some((r) => r.includes("requires >= 5 Plankton answers")),
    `Expected plankton streak protection reason, got: ${valD.reasons.join("; ")}`
  );
  console.log("✓ Rejection of constrained prompt with < 5 Plankton answers passed (Streak Protection)");

  console.log("\n=== 3. Testing tierFromPercentile with Small & Large Pools ===");

  const smallPoolN = 12;
  const smallPoolTiers = new Set<string>();
  for (let i = 0; i < smallPoolN; i++) {
    smallPoolTiers.add(tierFromPercentile(i, smallPoolN));
  }
  console.assert(tierFromPercentile(0, smallPoolN) === "plankton", "Index 0 must be plankton");
  console.assert(tierFromPercentile(1, smallPoolN) === "tooclever", "Index 1 must be tooclever");
  console.assert(tierFromPercentile(smallPoolN - 1, smallPoolN) === "krillion", "Last index must be krillion");
  console.assert(smallPoolTiers.size === 6, `Expected all 6 tiers in small pool of 12, got ${smallPoolTiers.size}`);
  console.log("✓ Small pool N=12 guarantees all 6 tiers without starvation");

  const largePoolN = 100;
  const largePoolTiers = new Set<string>();
  for (let i = 0; i < largePoolN; i++) {
    largePoolTiers.add(tierFromPercentile(i, largePoolN));
  }
  console.assert(tierFromPercentile(0, largePoolN) === "plankton", "Large pool index 0 must be plankton");
  console.assert(tierFromPercentile(largePoolN - 1, largePoolN) === "krillion", "Large pool last index must be krillion");
  console.assert(largePoolTiers.size === 6, `Expected all 6 tiers in large pool of 100, got ${largePoolTiers.size}`);
  console.log("✓ Large pool N=100 properly spans all 6 tiers");

  console.log("\n=== 4. Testing Dynamic Anchor Pillars & Deterministic Sampling ===");
  const sampledA = sampleDailyPillars(7, "2026-11-22");
  const sampledB = sampleDailyPillars(7, "2026-11-22");
  const sampledC = sampleDailyPillars(7, "2026-11-25");

  console.assert(sampledA.length === 7, `Expected 7 pillars, got ${sampledA.length}`);
  console.assert(
    new Set(sampledA.map((p) => p.id)).size === 7,
    "Expected 7 distinct pillars in a single day"
  );
  console.assert(
    JSON.stringify(sampledA.map((p) => p.id)) === JSON.stringify(sampledB.map((p) => p.id)),
    "Expected identical pillar order for identical date seed"
  );
  console.assert(
    JSON.stringify(sampledA.map((p) => p.id)) !== JSON.stringify(sampledC.map((p) => p.id)),
    "Expected different pillar distribution for different date seed"
  );

  for (const p of ANCHOR_PILLARS) {
    console.assert(p.canonicalFallback, `Pillar ${p.id} must have a canonical fallback`);
    console.assert(p.canonicalFallback.samplePlankton.length >= 3, `Pillar ${p.id} must have >= 3 plankton answers`);
    console.assert(p.canonicalFallback.subtopicKey.includes(":"), `Pillar ${p.id} subtopicKey must be in format 'pillar:slug'`);
  }
  console.log("✓ Dynamic Anchor Pillars & Deterministic Sampling verified (7 distinct, seeded, canonical fallbacks)");

  console.log("\nALL TESTS PASSED! 🎉");
}

runTests();
