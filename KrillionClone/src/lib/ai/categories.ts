import { and, gte, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { prompts } from "@/lib/db/schema";
import { PromptArchetype } from "./tier-validator";

// ============================================================================
// 1. ANCHOR PILLARS & TAXONOMY
// ============================================================================

export interface CanonicalFallbackTheme {
  subtopicKey: string;
  subThemeTitle: string;
  text: string;
  samplePlankton: [string, string, string];
  archetype: PromptArchetype;
  estimatedPoolSize: number;
}

export interface AnchorPillar {
  id: string;
  name: string;
  tag: string; // Used in UI chip, e.g. "CINEMA"
  description: string;
  examples: string[];
  canonicalFallback: CanonicalFallbackTheme;
}

export const ANCHOR_PILLARS: AnchorPillar[] = [
  {
    id: "cinema",
    name: "Cinema & Film",
    tag: "CINEMA",
    description: "Feature films, directors, genres, cinematic eras, Oscars, and franchises",
    examples: ["Heist & Caper Movies", "90s Sci-Fi Classics", "Oscar Best Picture Winners", "80s Action Blockbusters"],
    canonicalFallback: {
      subtopicKey: "cinema:90s_scifi",
      subThemeTitle: "90s Sci-Fi Movies",
      text: "Name a science fiction movie released in the 1990s",
      samplePlankton: ["The Matrix", "Jurassic Park", "Men in Black"],
      archetype: "expansive",
      estimatedPoolSize: 120,
    },
  },
  {
    id: "music",
    name: "Music & Audio",
    tag: "MUSIC",
    description: "Musical genres, historical eras, iconic artists, instruments, and albums",
    examples: ["70s Rock Bands", "Golden Era Hip-Hop", "Orchestral Symphony Instruments", "90s One-Hit Wonders"],
    canonicalFallback: {
      subtopicKey: "music:70s_rock",
      subThemeTitle: "70s Rock Bands & Artists",
      text: "Name a rock band or musical artist active in the 1970s",
      samplePlankton: ["Led Zeppelin", "Queen", "Pink Floyd"],
      archetype: "expansive",
      estimatedPoolSize: 150,
    },
  },
  {
    id: "sports",
    name: "Sports & Athletics",
    tag: "SPORTS",
    description: "Olympic games, legendary athletes, world tournaments, leagues, and sports feats",
    examples: ["Summer Olympic Events", "FIFA World Cup Nations", "NBA Hall of Fame Legends", "Racket Sports"],
    canonicalFallback: {
      subtopicKey: "sports:summer_olympics",
      subThemeTitle: "Summer Olympic Sports",
      text: "Name an official sport contested at the Summer Olympic Games",
      samplePlankton: ["Swimming", "Gymnastics", "Track and Field"],
      archetype: "expansive",
      estimatedPoolSize: 80,
    },
  },
  {
    id: "nature",
    name: "Animals & Wildlife",
    tag: "NATURE",
    description: "Living species, marine biology, dinosaurs, carnivores, and animal behaviors",
    examples: ["Venomous & Poisonous Creatures", "Carnivorous Mammals", "Deep-Sea Marine Life", "Prehistoric Dinosaurs"],
    canonicalFallback: {
      subtopicKey: "nature:carnivorous_mammals",
      subThemeTitle: "Carnivorous Mammals",
      text: "Name a mammal species that is known to be primarily carnivorous",
      samplePlankton: ["Lion", "Wolf", "Polar Bear"],
      archetype: "expansive",
      estimatedPoolSize: 100,
    },
  },
  {
    id: "gaming_tech",
    name: "Video Games & Tech",
    tag: "GAMING",
    description: "Classic and modern video games, consoles, game mechanics, and computing history",
    examples: ["90s Retro Platformers", "FPS Video Game Weapons", "First-Party Nintendo Franchises", "RPG Magic Spells"],
    canonicalFallback: {
      subtopicKey: "gaming:nintendo_franchises",
      subThemeTitle: "Nintendo Game Franchises",
      text: "Name a first-party Nintendo video game franchise or series",
      samplePlankton: ["Super Mario", "The Legend of Zelda", "Pokemon"],
      archetype: "expansive",
      estimatedPoolSize: 75,
    },
  },
  {
    id: "history_myth",
    name: "History & Mythology",
    tag: "HISTORY & MYTH",
    description: "Ancient civilizations, folklore, world leaders, mythological beasts, and legendary battles",
    examples: ["Greek & Norse Mythical Beasts", "Ancient Roman Emperors", "Medieval European Castles", "Famous Maritime Pirates"],
    canonicalFallback: {
      subtopicKey: "history_myth:mythical_beasts",
      subThemeTitle: "Mythological Beasts & Monsters",
      text: "Name a monster or beast from Greek or Norse mythology",
      samplePlankton: ["Minotaur", "Hydra", "Kraken"],
      archetype: "expansive",
      estimatedPoolSize: 90,
    },
  },
  {
    id: "food_lifestyle",
    name: "Food, Drink & Culture",
    tag: "FOOD & DRINK",
    description: "World cuisines, cocktails, desserts, cheeses, and culinary heritage",
    examples: ["Classic Cocktail Bar Drinks", "Cheeses of Europe", "Street Food & Night Market Delicacies", "Traditional Pasta Shapes"],
    canonicalFallback: {
      subtopicKey: "food_lifestyle:classic_cocktails",
      subThemeTitle: "Classic Cocktails",
      text: "Name a classic cocktail served in bars",
      samplePlankton: ["Margarita", "Martini", "Old Fashioned"],
      archetype: "expansive",
      estimatedPoolSize: 110,
    },
  },
  {
    id: "geography",
    name: "Geography & Landmarks",
    tag: "GEOGRAPHY",
    description: "Countries, capitals, islands, mountain ranges, rivers, and geographic wonders",
    examples: ["Sovereign Island Nations", "Landlocked Countries", "Major World Rivers", "World Capital Cities"],
    canonicalFallback: {
      subtopicKey: "geography:island_nations",
      subThemeTitle: "Sovereign Island Nations",
      text: "Name a sovereign country that is entirely located on an island or archipelago",
      samplePlankton: ["Japan", "United Kingdom", "Madagascar"],
      archetype: "expansive",
      estimatedPoolSize: 70,
    },
  },
  {
    id: "pop_culture",
    name: "Pop Culture & Fandom",
    tag: "POP CULTURE",
    description: "Fictional universes, weapons, superhero aliases, iconic movie quotes, and anime",
    examples: ["Fictional Weapons", "Superhero Secret Identities", "Iconic Mecha & Giant Robots", "Fictional Vehicles"],
    canonicalFallback: {
      subtopicKey: "pop_culture:fictional_weapons",
      subThemeTitle: "Fictional Weapons",
      text: "Name a fictional weapon from a movie, TV show, or video game",
      samplePlankton: ["Lightsaber", "Excalibur", "Mjolnir"],
      archetype: "expansive",
      estimatedPoolSize: 150,
    },
  },
  {
    id: "science_space",
    name: "Science & Astronomy",
    tag: "SCIENCE",
    description: "Periodic elements, astronomy, physics discoveries, inventions, and constellations",
    examples: ["Elements of the Periodic Table", "Named Astronomical Constellations", "Major Scientific Inventions", "Types of Clouds"],
    canonicalFallback: {
      subtopicKey: "science_space:periodic_elements",
      subThemeTitle: "Periodic Table Elements",
      text: "Name a chemical element found on the standard periodic table",
      samplePlankton: ["Oxygen", "Gold", "Hydrogen"],
      archetype: "expansive",
      estimatedPoolSize: 118,
    },
  },
];

// Backward-compatible Master Taxonomy
export interface TriviaDomain {
  id: string;
  name: string;
  description: string;
  examples: string[];
}

export const MASTER_TAXONOMY: TriviaDomain[] = ANCHOR_PILLARS.map((p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  examples: p.examples,
}));

export const CANONICAL_FALLBACK_PROMPTS = ANCHOR_PILLARS.slice(0, 7).map((p, idx) => ({
  roundIndex: idx,
  category: `${p.tag} • ${p.canonicalFallback.subThemeTitle}`,
  text: p.canonicalFallback.text,
}));

// ============================================================================
// 2. DETERMINISTIC PILLAR SAMPLING
// ============================================================================

/**
 * Deterministically sample 7 distinct pillars from ANCHOR_PILLARS using target date as seed.
 */
export function sampleDailyPillars(count = 7, dateStr?: string): AnchorPillar[] {
  const pool = [...ANCHOR_PILLARS];

  if (dateStr) {
    let seed = 0;
    for (let i = 0; i < dateStr.length; i++) {
      seed = (seed * 31 + dateStr.charCodeAt(i)) >>> 0;
    }

    const pseudoRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(pseudoRandom() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  } else {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  return pool.slice(0, count);
}

// Backward-compatible alias
export function sampleDailyCategories(count = 7, dateStr?: string): TriviaDomain[] {
  return sampleDailyPillars(count, dateStr).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    examples: p.examples,
  }));
}

// ============================================================================
// 3. 14-DAY ANTI-REPETITION MEMORY
// ============================================================================

/**
 * Queries Postgres for the last 14 days of prompts relative to targetDate.
 * Extracts used subtopicKeys and category titles to enforce the cooldown blacklist.
 */
export async function getRecentSubtopicKeys(targetDate: string, days = 14): Promise<Set<string>> {
  const recentKeys = new Set<string>();

  try {
    const target = new Date(`${targetDate}T00:00:00Z`);
    const since = new Date(target.getTime() - days * 24 * 60 * 60 * 1000);
    const sinceStr = since.toISOString().slice(0, 10);

    const rows = await db
      .select({
        date: prompts.date,
        category: prompts.category,
        paramsJson: prompts.paramsJson,
      })
      .from(prompts)
      .where(and(gte(prompts.date, sinceStr), lt(prompts.date, targetDate)));

    for (const row of rows) {
      if (row.paramsJson) {
        try {
          const parsed = JSON.parse(row.paramsJson);
          if (parsed.subtopicKey) {
            recentKeys.add(String(parsed.subtopicKey).toLowerCase().trim());
          }
        } catch {}
      }

      if (row.category) {
        // e.g. "CINEMA • Heist & Caper Movies" -> "cinema:heist_caper"
        const parts = row.category.split("•").map((s) => s.trim().toLowerCase());
        if (parts.length >= 2) {
          const slug = parts[1].replace(/[^a-z0-9]+/g, "_").slice(0, 30);
          recentKeys.add(`${parts[0]}:${slug}`);
        }
      }
    }
  } catch (err) {
    console.warn("[Categories] Could not fetch recent subtopic keys from DB:", err);
  }

  return recentKeys;
}

// ============================================================================
// 4. DYNAMIC PHASE 1 GENERATION & GRANULAR SLOT SWAP
// ============================================================================

export interface DynamicPromptTheme {
  roundIndex: number;
  pillarId: string;
  pillarName: string;
  pillarTag: string;
  subtopicKey: string;
  subThemeTitle: string;
  category: string; // Formatted as "PILLAR • Sub-Theme Title"
  text: string;
  archetype: PromptArchetype;
  estimatedPoolSize: number;
  samplePlankton: string[];
}

interface GeminiThemeCandidate {
  roundIndex: number;
  pillarId: string;
  subtopicKey: string;
  subThemeTitle: string;
  text: string;
  estimatedPoolSize: number;
  samplePlankton: string[];
  archetype?: PromptArchetype;
}

/**
 * Generates 7 fresh, highly-specific dynamic prompt themes for targetDate.
 * Applies strict pre-flight validation and performs Granular Slot Swaps
 * to ensure that one flawed AI suggestion doesn't compromise the other 6.
 */
export async function generateDynamicDailyThemes(params: {
  apiKey: string;
  targetDate: string;
  dayNumber: number;
  includeConstrained?: boolean;
  recentSubtopicKeys?: Set<string>;
}): Promise<DynamicPromptTheme[]> {
  const { apiKey, targetDate, dayNumber, includeConstrained = false } = params;
  const recentKeys = params.recentSubtopicKeys ?? (await getRecentSubtopicKeys(targetDate));

  // 1. Sample 7 distinct anchor pillars
  const pillars = sampleDailyPillars(7, targetDate);

  // 2. Identify constrained slot (Round 4 / roundIndex 3 if enabled)
  const constrainedIndex = includeConstrained ? 3 : -1;

  const pillarDescriptions = pillars
    .map((p, idx) => {
      const isConstrained = idx === constrainedIndex;
      const constraintRule = isConstrained
        ? `[CONSTRAINED PUZZLE ROUND]: Must feature a finite wordplay/letter filter (e.g. "Name a country or territory with the letter F in its name", "Name a chemical element ending in -on"). Requires 26-50 total valid answers with >= 5 obvious Plankton answers.`
        : `[EXPANSIVE ROUND]: Well-defined, bounded criteria with roughly 150 to 500 real-world valid answers using concrete qualifiers (e.g. "Name an Olympic Figure Skating Singles Gold Medalist" or "Name an Olympic 100m Sprint Gold Medalist" rather than unbounded catch-alls like "Name any Olympic gold medalist"), with >= 5 universally obvious Plankton answers.`;
      return `- Round ${idx + 1} (${p.tag}): Pillar "${p.name}". ${constraintRule}`;
    })
    .join("\n");

  const blacklistLines = Array.from(recentKeys).slice(0, 50);
  const blacklistText =
    blacklistLines.length > 0
      ? `DO NOT REUSE OR GENERATE CLOSE VARIANTS OF THESE RECENT SUBTOPICS (COOLDOWN BLACKLIST):\n${blacklistLines
          .map((k) => `  * ${k}`)
          .join("\n")}`
      : `No recent subtopic cooldowns active.`;

  const promptText = `You are the lead trivia curator for LKrillion Daily Dive #${dayNumber} (${targetDate}).
Krillion is a deep-dive trivia game where obvious answers barely count and obscure answers sink players deep.

TASK:
Generate 7 fresh, highly-specific, and culturally vibrant trivia prompts matching the 7 sampled pillars below.
DO NOT use generic categories (e.g., do NOT just say "Movies" or "Music") or unbounded multi-thousand catch-alls (e.g., do NOT say "Name any Olympic gold medalist"). Instead, define a crisp, bounded sub-theme lens (~150 to 500 valid real-world entities) using concrete qualifiers such as era, discipline/event, platform, award, or region (e.g. "Heist & Caper Movies", "Golden Era 90s Hip-Hop", "Olympic Figure Skating Singles Gold Medalists", "Venomous & Poisonous Creatures").

SAMPLED PILLARS FOR TODAY:
${pillarDescriptions}

${blacklistText}

STRICT PRE-FLIGHT VALIDATION CRITERIA:
1. Every prompt text MUST start with "Name a..." or "Name an...".
2. "subtopicKey" MUST be in format "pillar_slug:specific_subgenre" (e.g. "cinema:heist_caper", "music:90s_hiphop").
3. "samplePlankton" MUST contain 3 universally recognizable, common-sense answers so everyday players DO NOT break their daily streak on Round 1.
4. "estimatedPoolSize": Must be between 150 and 500 for expansive rounds (well-defined bounded pool; avoid tiny <150 sets and unbounded 2,000+ catch-alls); 26 to 50 for the constrained round.
5. Objective verifiability: No subjective opinions ("underrated movies"), only factual entities.
6. Bounded Scope: Expansive prompts must include concrete qualifiers (era, event/discipline, medium, taxonomy, or rule) so the real-world answer pool is rich (~150–500 items) rather than an unmanageable catch-all.

Return ONLY valid JSON matching this exact schema:
{
  "themes": [
    {
      "roundIndex": 0,
      "pillarId": "${pillars[0].id}",
      "subtopicKey": "cinema:heist_caper",
      "subThemeTitle": "Heist & Caper Movies",
      "text": "Name a movie featuring a major bank robbery, art heist, or elaborate con",
      "estimatedPoolSize": 220,
      "samplePlankton": ["Ocean's Eleven", "Inception", "The Italian Job"],
      "archetype": "expansive"
    }
  ]
}`;

  let candidates: GeminiThemeCandidate[] = [];

  const models = ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-3.8-flash"];
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey
      )}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.8,
            maxOutputTokens: 4096,
          },
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim();
        if (text) {
          let cleaned = text;
          if (cleaned.startsWith("```json")) {
            cleaned = cleaned.replace(/^```json\s*/, "").replace(/\s*```$/, "");
          } else if (cleaned.startsWith("```")) {
            cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
          }
          cleaned = cleaned.replace(/,\s*([\]}])/g, "$1");
          const parsed = JSON.parse(cleaned) as { themes?: GeminiThemeCandidate[] };
          if (Array.isArray(parsed.themes) && parsed.themes.length === 7) {
            candidates = parsed.themes;
            break;
          }
        }
      }
    } catch (err) {
      console.warn(`[Categories] Model ${model} failed for Phase 1 themes:`, err);
    }
  }

  // 3. Strict Pre-Flight Vetting with Granular Slot Swap
  const finalThemes: DynamicPromptTheme[] = [];

  for (let idx = 0; idx < 7; idx++) {
    const pillar = pillars[idx];
    const isConstrained = idx === constrainedIndex;
    const expectedArchetype: PromptArchetype = isConstrained ? "constrained" : "expansive";
    const candidate = candidates.find((c) => c.roundIndex === idx) ?? candidates[idx];

    let isValid = false;
    let failureReason = "";

    if (candidate) {
      const pool = candidate.estimatedPoolSize ?? 0;
      const plankton = Array.isArray(candidate.samplePlankton) ? candidate.samplePlankton : [];
      const subKey = String(candidate.subtopicKey ?? "").toLowerCase().trim();

      if (isConstrained) {
        if (pool < 26) failureReason = `Constrained pool size (${pool}) < 26`;
      } else {
        if (pool < 150) failureReason = `Expansive pool size (${pool}) < 150`;
      }

      if (!failureReason && plankton.length < 2) {
        failureReason = `Sample plankton count (${plankton.length}) < 2`;
      }

      if (!failureReason && recentKeys.has(subKey)) {
        failureReason = `Subtopic key "${subKey}" is in 14-day cooldown blacklist`;
      }

      if (!failureReason && !candidate.text?.toLowerCase().startsWith("name a")) {
        failureReason = `Prompt text "${candidate.text}" does not start with "Name a..."`;
      }

      if (!failureReason) {
        isValid = true;
      }
    } else {
      failureReason = "No AI candidate received for slot";
    }

    if (isValid && candidate) {
      finalThemes.push({
        roundIndex: idx,
        pillarId: pillar.id,
        pillarName: pillar.name,
        pillarTag: pillar.tag,
        subtopicKey: candidate.subtopicKey,
        subThemeTitle: candidate.subThemeTitle,
        category: `${pillar.tag} • ${candidate.subThemeTitle}`,
        text: candidate.text,
        archetype: expectedArchetype,
        estimatedPoolSize: candidate.estimatedPoolSize,
        samplePlankton: candidate.samplePlankton,
      });
    } else {
      // Granular Slot Swap: Swap only this slot to canonical fallback
      console.warn(
        `[Categories] Granular Slot Swap on Round ${idx + 1} (${pillar.tag}): AI rejected (${failureReason}). Falling back to canonical pillar theme.`
      );
      const fallback = pillar.canonicalFallback;
      finalThemes.push({
        roundIndex: idx,
        pillarId: pillar.id,
        pillarName: pillar.name,
        pillarTag: pillar.tag,
        subtopicKey: fallback.subtopicKey,
        subThemeTitle: fallback.subThemeTitle,
        category: `${pillar.tag} • ${fallback.subThemeTitle}`,
        text: fallback.text,
        archetype: fallback.archetype,
        estimatedPoolSize: fallback.estimatedPoolSize,
        samplePlankton: [...fallback.samplePlankton],
      });
    }
  }

  return finalThemes;
}
