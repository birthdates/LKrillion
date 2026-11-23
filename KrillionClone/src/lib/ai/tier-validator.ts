import { TierId } from "@/lib/game/constants";
import { normalizeAnswer } from "@/lib/game/normalize";

export interface TierAnswer {
  canonical: string;
  aliases?: string[];
  tier: Exclude<TierId, "miss">;
}

export type PromptArchetype = "expansive" | "constrained";

export interface PromptCandidate {
  roundIndex?: number;
  category?: string;
  text: string;
  archetype?: PromptArchetype;
  templateKey?: string | null;
  params?: Record<string, unknown> | null;
  answers?: TierAnswer[];
}

export interface TierCounts {
  krillion: number;
  deepcut: number;
  rare: number;
  tooclever: number;
  schooler: number;
  plankton: number;
}

export type PoolSizeCategory = "constrained" | "small" | "medium" | "large";

export const MINIMUM_EXPANSIVE_ANSWERS = 100;
export const MINIMUM_CONSTRAINED_ANSWERS = 26;

export const REQUIRED_TIERS: ReadonlyArray<Exclude<TierId, "miss">> = [
  "krillion",
  "deepcut",
  "rare",
  "tooclever",
  "schooler",
  "plankton",
] as const;

export function getPoolSizeCategory(total: number, archetype: PromptArchetype = "expansive"): PoolSizeCategory {
  if (archetype === "constrained") return "constrained";
  if (total < 60) return "small";
  if (total <= 85) return "medium";
  return "large";
}

export function countAnswersByTier(answers: TierAnswer[]): TierCounts {
  const counts: TierCounts = {
    krillion: 0,
    deepcut: 0,
    rare: 0,
    tooclever: 0,
    schooler: 0,
    plankton: 0,
  };

  for (const a of answers) {
    if (a.tier in counts) {
      counts[a.tier as keyof TierCounts]++;
    }
  }

  return counts;
}

export interface ValidationResult {
  valid: boolean;
  totalValidAnswers: number;
  poolCategory: PoolSizeCategory;
  counts: TierCounts;
  missingTiers: Exclude<TierId, "miss">[];
  reasons: string[];
}

/**
 * Validates that a prompt satisfies tier and density requirements:
 * - Constrained prompts: >= 26 answers total, at least 5 in Plankton, Schooler, Too Clever, Rare, Deep Cut, and at least 1 in Krillion.
 * - Expansive prompts: >= 50 answers total, full 6-tier coverage.
 */
export function validatePromptAnswers(prompt: PromptCandidate): ValidationResult {
  // Dataset prompts evaluate dynamically against the local DB
  if (prompt.templateKey) {
    return {
      valid: true,
      totalValidAnswers: 0,
      poolCategory: "large",
      counts: {
        krillion: 1,
        deepcut: 1,
        rare: 1,
        tooclever: 1,
        schooler: 1,
        plankton: 1,
      },
      missingTiers: [],
      reasons: [],
    };
  }

  const reasons: string[] = [];
  const rawAnswers = prompt.answers ?? [];
  const archetype: PromptArchetype = prompt.archetype ?? "expansive";

  // Deduplicate by normalized form
  const seen = new Set<string>();
  const validAnswers: TierAnswer[] = [];

  for (const ans of rawAnswers) {
    const trimmed = (ans.canonical ?? "").trim();
    if (!trimmed) continue;
    const norm = normalizeAnswer(trimmed);
    if (!norm) continue;
    if (seen.has(norm)) continue;
    seen.add(norm);

    if (REQUIRED_TIERS.includes(ans.tier)) {
      validAnswers.push({
        canonical: trimmed,
        aliases: (ans.aliases ?? []).map((a) => a.trim()).filter(Boolean),
        tier: ans.tier,
      });
    }
  }

  const total = validAnswers.length;
  const poolCategory = getPoolSizeCategory(total, archetype);
  const counts = countAnswersByTier(validAnswers);

  const missingTiers: Exclude<TierId, "miss">[] = [];
  for (const tier of REQUIRED_TIERS) {
    if (counts[tier as keyof TierCounts] < 1) {
      missingTiers.push(tier);
    }
  }

  if (archetype === "constrained") {
    if (total < MINIMUM_CONSTRAINED_ANSWERS) {
      reasons.push(
        `Constrained prompt total valid answers (${total}) is below required minimum of ${MINIMUM_CONSTRAINED_ANSWERS}`
      );
    }
    if (counts.plankton < 5) reasons.push(`Constrained prompt requires >= 5 Plankton answers (got ${counts.plankton})`);
    if (counts.schooler < 5) reasons.push(`Constrained prompt requires >= 5 Schooler answers (got ${counts.schooler})`);
    if (counts.tooclever < 5) reasons.push(`Constrained prompt requires >= 5 Too Clever answers (got ${counts.tooclever})`);
    if (counts.rare < 5) reasons.push(`Constrained prompt requires >= 5 Rare answers (got ${counts.rare})`);
    if (counts.deepcut < 5) reasons.push(`Constrained prompt requires >= 5 Deep Cut answers (got ${counts.deepcut})`);
    if (counts.krillion < 1) reasons.push(`Constrained prompt requires >= 1 Krillion answer (got ${counts.krillion})`);
  } else {
    // Expansive prompt (target 150–220 answers; minimum floor 50)
    if (total < MINIMUM_EXPANSIVE_ANSWERS) {
      reasons.push(
        `Expansive prompt total valid answers (${total}) is below required minimum of ${MINIMUM_EXPANSIVE_ANSWERS}`
      );
    }
    const maxSchooler = Math.max(18, Math.floor(total * 0.25));
    if (counts.plankton < 5) reasons.push(`Expansive prompt requires >= 5 Plankton answers (got ${counts.plankton})`);
    if (counts.schooler < 8) reasons.push(`Expansive prompt requires >= 8 Schooler answers (got ${counts.schooler})`);
    if (counts.schooler > maxSchooler) {
      reasons.push(
        `Expansive prompt Schooler tier is bloated (${counts.schooler} answers, max ${maxSchooler} allowed for pool size ${total}). Shift franchise staples and lore to Rare (+60) or Deep Cut (+85).`
      );
    }
    if (counts.rare < 15) reasons.push(`Expansive prompt requires >= 15 Rare answers (got ${counts.rare})`);
    if (counts.deepcut < 15) reasons.push(`Expansive prompt requires >= 15 Deep Cut answers (got ${counts.deepcut})`);
    if (counts.krillion < 2) reasons.push(`Expansive prompt requires >= 2 Krillion answers (got ${counts.krillion})`);
    if (missingTiers.length > 0) {
      reasons.push(`Missing required tiers with >= 1 answer: [${missingTiers.join(", ")}]`);
    }
  }

  if (!prompt.text || prompt.text.trim().length < 5) {
    reasons.push("Prompt text is missing or too short");
  }

  return {
    valid: reasons.length === 0,
    totalValidAnswers: total,
    poolCategory,
    counts,
    missingTiers,
    reasons,
  };
}

/**
 * Returns prompt instructions describing the reverse-cascade generation
 * and expansive pool rules for open trivia topics.
 */
export function getPromptGenerationRules(): string {
  return `### LKrillion Prompt Generation Rules & Expansive Answer Requirements

1. **Well-Defined Expansive Trivia Prompts Only**:
   - Prompts MUST have well-defined, bounded criteria with roughly 150 to 500 real possibilities (e.g. "Name a fictional weapon", "Name a Greek or Norse mythical monster", "Name an Olympic Figure Skating singles gold medalist", "Name a 1990s sci-fi movie", "Name an orchestral musical instrument").
   - Narrow, closed-set questions (e.g. "Planets in the solar system", "Countries bordering Brazil", "Actors who played James Bond") are strictly FORBIDDEN.

2. **Large Answer Bank (180–280 Answers Target)**:
   - Every expansive prompt MUST contain at least 100 valid answers (target 180–280 answers) so real niche guesses hit the local bank immediately.

3. **Reverse-Cascade Generation (Rarest First)**:
   - **"krillion" (One in a Krillion, 100 pts) [10–20 answers]**:
     ELITE TRENCH-FLOOR GEMS. Ultra-obscure, real niche cult media, forgotten indie work, or deep cult arcana that only 1 in a million trivia players know (e.g. "Chenqing", "AUTOMAGIC.exe", "The Lazy Gun", "Tuvalu", "Nauru").
   - **"deepcut" (85 pts) [60–95 answers]**:
     HARDCORE TRIVIA PICKS & FRANCHISE DEEP LORE. Specific named items, quest rewards, cult favorites, or secret lore that dedicated fans of the genre or media know and feel proud of guessing, but casual players don't (e.g. "Wunderwaffe DG-2", "Wabbajack", "Soul Reaver", "Gungnir", "Masamune", "Blade of Olympus", "Monado", "Rebellion", "Binturong", "Timor-Leste", "Comoros", "Vanuatu"). Target 60–95 answers!
   - **"rare" (60 pts) [55–85 answers]**:
     FRANCHISE STAPLES & SOLID ENTHUSIAST PICKS. Distinctive franchise weapons, regional nations, or famous works recognizable to medium enthusiasts (e.g. "Needler", "Energy Sword", "Gravity Gun", "Hidden Blade", "Keyblade", "Blades of Chaos", "Frostmourne", "Ashbringer", "Bahrain", "Brunei", "Fiji", "Maldives", "Fire Emblem", "Pikmin"). Target 55–85 answers!
   - **"tooclever" (15 pts) [12–22 answers]**: THE FALSE OBSCURITY TRAP. Clichés players guess thinking they are sneaky, or non-sovereign territories (e.g. "BFG 9000", "Portal Gun", "Excalibur II", "Greenland", "Puerto Rico").
   - **"schooler" (30 pts) [25–36 answers]**: Solid mid-tier, common/well-known answers (e.g. "Master Sword", "Buster Sword", "Phaser", "Ray Gun", "Crowbar", "Indonesia", "Philippines", "Cuba", "Metroid", "Donkey Kong").
   - **"plankton" (10 pts) [14–22 answers]**: Obvious default blurt-outs anyone on the street knows (e.g. "Lightsaber", "Excalibur", "Mjolnir", "Batarang", "Captain America's Shield", "Japan", "United Kingdom", "Australia", "Super Mario", "Pokemon").

4. **Guaranteed 6 Tiers**:
   - EVERY prompt MUST have answers in ALL 6 tiers: krillion >= 4 (target 10–20), deepcut >= 30 (target 60–95), rare >= 25 (target 55–85), tooclever >= 5 (target 12–22), schooler >= 10 (target 25–36), plankton >= 6 (target 14–22).

5. **Formatting**:
   - "canonical": Title case for proper nouns / titles, sentence case for general items.
   - "aliases": Common abbreviations, acronyms, and alternative names.`;
}

/**
 * Returns prompt instructions for a calibrated constrained puzzle prompt.
 * Ensures minimum 5 per tier + 1 Krillion, and protects streak players with accessible Plankton answers.
 */
export function getConstrainedPromptGenerationRules(): string {
  return `### LKrillion Constrained Puzzle Prompt Rules (Streak-Friendly)

1. **Calibrated Constraint Scope**:
   - The question must feature a clever constraint (letter pattern, wordplay, geographic/scientific filter) that has between 26 and 50 valid answers in the real world.
   - Examples of good constraints:
     - "Name a country or territory with the letter F in its name" (France, Finland, Fiji, Afghanistan, Burkina Faso, Central African Republic, etc.)
     - "Name a country ending in the letter A" (Canada, China, India, Russia, America, etc.)
     - "Name a chemical element ending in -on" (Carbon, Neon, Silicon, Argon, Iron, Xenon, Radon, Boron, etc.)
     - "Name a bird with a single-syllable English name" (Crow, Hawk, Duck, Swan, Gull, Wren, Lark, Owl, Dove, etc.)
     - "Name a European capital city" (London, Paris, Rome, Berlin, Madrid, etc.)

2. **PROTECT DAILY STREAKS (Accessible Plankton Answers)**:
   - The prompt MUST NOT be impossibly obscure.
   - The "plankton" tier MUST contain at least 5 universally known, obvious answers that any casual player can blurt out within 5 seconds to preserve their streak (>0 points).

3. **Mandatory Tier Allocation (30–45 total answers)**:
   - **"plankton" (10 pts)**: AT LEAST 5 obvious, mainstream answers.
   - **"schooler" (30 pts)**: AT LEAST 5 common, standard answers.
   - **"tooclever" (15 pts)**: AT LEAST 5 trap picks or popular technicalities.
   - **"rare" (60 pts)**: AT LEAST 5 lesser-known valid answers.
   - **"deepcut" (85 pts)**: AT LEAST 5 genuinely obscure answers.
   - **"krillion" (100 pts)**: Exactly 1 to 2 trench-floor gems.

4. **Total Requirement**:
   - Minimum 26 answers total (every single tier MUST have >= 5 answers, Krillion has 1–2).
   - Any constrained prompt that cannot provide 5 answers in every single tier is rejected.`;
}
