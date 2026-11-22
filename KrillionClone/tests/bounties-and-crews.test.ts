import assert from "node:assert";
import {
  BOUNTY_TEMPLATES,
  getDailyBountyKeys,
  getEasternDateKey,
  getEasternWeekKey,
} from "@/lib/game/bounties";
import {
  CREW_MILESTONE_TIERS,
  generateInviteCode,
  getCrewMilestoneTier,
  normalizeCrewName,
} from "@/lib/game/crews";
import { CALLSIGNS } from "@/lib/game/callsigns";

console.log("🧪 Running Bounties & Crews test suite...");

// 1. Timezone date key tests
const d1 = new Date("2026-11-22T04:59:59.000Z"); // 11:59:59 PM EST on Nov 21
assert.strictEqual(getEasternDateKey(d1), "2026-11-21");

const d2 = new Date("2026-11-22T05:00:00.000Z"); // 12:00:00 AM EST on Nov 22
assert.strictEqual(getEasternDateKey(d2), "2026-11-22");

// 2. Week key test
const weekKey = getEasternWeekKey(d2);
assert.match(weekKey, /^2026-W\d{2}$/);

// 3. Deterministic daily bounty generation
const keysA = getDailyBountyKeys("2026-11-22");
const keysB = getDailyBountyKeys("2026-11-22");
assert.deepStrictEqual(keysA, keysB, "Keys must be deterministic for the same date");
assert.strictEqual(keysA.length, 3, "Must return 3 keys");
assert.strictEqual(new Set(keysA).size, 3, "All 3 keys must be distinct");

// 4. Linguistic bounty evaluations
const spell8 = BOUNTY_TEMPLATES.letters_min_8;
assert.strictEqual(spell8.checkRound!("elephant", "schooler"), true);
assert.strictEqual(spell8.checkRound!("dog", "schooler"), false);
assert.strictEqual(spell8.checkRound!("elephant", "miss"), false); // Miss does not count

const vowel = BOUNTY_TEMPLATES.start_vowel;
assert.strictEqual(vowel.checkRound!("Apple", "rare"), true);
assert.strictEqual(vowel.checkRound!("Banana", "rare"), false);

const krillK = BOUNTY_TEMPLATES.contains_letter_k;
assert.strictEqual(krillK.checkRound!("Koala", "rare"), true);
assert.strictEqual(krillK.checkRound!("Shark", "plankton"), true);
assert.strictEqual(krillK.checkRound!("Otter", "rare"), false);

// 5. Dive-level bounty evaluations (Round 7 completion)
const cleanTrawl = BOUNTY_TEMPLATES.single_dive_no_miss;
assert.strictEqual(
  cleanTrawl.checkDive!(
    [
      { submittedAnswer: "a", tier: "schooler", score: 30 },
      { submittedAnswer: "b", tier: "rare", score: 60 },
      { submittedAnswer: "c", tier: "plankton", score: 10 },
      { submittedAnswer: "d", tier: "deepcut", score: 85 },
      { submittedAnswer: "e", tier: "krillion", score: 100 },
      { submittedAnswer: "f", tier: "schooler", score: 30 },
      { submittedAnswer: "g", tier: "rare", score: 60 },
    ],
    375,
    3750
  ),
  true
);

assert.strictEqual(
  cleanTrawl.checkDive!(
    [
      { submittedAnswer: "a", tier: "schooler", score: 30 },
      { submittedAnswer: "b", tier: "miss", score: 0 },
      { submittedAnswer: "c", tier: "plankton", score: 10 },
      { submittedAnswer: "d", tier: "deepcut", score: 85 },
      { submittedAnswer: "e", tier: "krillion", score: 100 },
      { submittedAnswer: "f", tier: "schooler", score: 30 },
      { submittedAnswer: "g", tier: "rare", score: 60 },
    ],
    315,
    3150
  ),
  false,
  "Clean trawl must fail if any round was a miss"
);

const depth3500 = BOUNTY_TEMPLATES.single_dive_depth_3500;
assert.strictEqual(depth3500.checkDive!([], 350, 3500), true);
assert.strictEqual(depth3500.checkDive!([], 340, 3400), false);

// 6. Crew milestone tier calculation
assert.strictEqual(getCrewMilestoneTier(10_000), 0);
assert.strictEqual(getCrewMilestoneTier(25_000), 1);
assert.strictEqual(getCrewMilestoneTier(75_000), 2);
assert.strictEqual(getCrewMilestoneTier(150_000), 3);
assert.strictEqual(getCrewMilestoneTier(300_000), 4);
assert.strictEqual(getCrewMilestoneTier(500_000), 4);

// 7. Invite code generation
const code1 = generateInviteCode();
const code2 = generateInviteCode();
assert.strictEqual(code1.length, 6);
assert.strictEqual(code2.length, 6);
assert.match(code1, /^[ACDEFGHJKLMNPQRSTUVWXYZ2345679]{6}$/);

// 8. Crew name normalization
assert.strictEqual(normalizeCrewName("  Hadal   Vanguard  "), "hadal vanguard");

// 9. Callsign catalog integrity
assert.strictEqual(CALLSIGNS.deckhand.name, "Deckhand");
assert.strictEqual(CALLSIGNS.flotilla_ace.name, "Flotilla Ace");
assert.strictEqual(CREW_MILESTONE_TIERS.length, 4);

console.log("✅ All Bounties & Crews unit tests passed successfully!");
