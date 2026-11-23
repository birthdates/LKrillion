export type TierId =
  | "plankton"
  | "tooclever"
  | "schooler"
  | "rare"
  | "deepcut"
  | "krillion"
  | "miss";

export interface TierDefinition {
  id: TierId;
  name: string;
  score: number;
  emoji: string;
  blurb: string;
  /** Normalized ocean depth [0..1] for UI positioning */
  depth: number;
  color: string;
  colorblindColor: string;
  cssVar: string;
}

export interface ScoreBand {
  min: number;
  tier: Exclude<TierId, "miss" | "tooclever">;
  range: string;
  verdict: string;
}

export const GAME_CONFIG = {
  ROUNDS_PER_DAY: 7,
  PROMPT_DURATION_SECONDS: 25,
  PROMPT_DURATION_MS: 25_000,
  DESCENT_COUNTDOWN_SECONDS: 3,
  DESCENT_COUNTDOWN_MS: 3_000,
  INITIAL_DESCENT_COUNTDOWN_SECONDS: 3,
  INITIAL_DESCENT_COUNTDOWN_MS: 3_000,
  MAX_DAY_SCORE: 700,
  /** Score * 10 = meters below surface (e.g. 415 pts -> -4,150m) */
  DEPTH_METERS_PER_POINT: 10,
  MISS_EMOJI: "⬛",
  DAILY_RESET_UTC_HOUR: 5,
  FONT_DISPLAY: '"VT323", monospace',
} as const;

export const COLORS = {
  // Core ocean & UI surfaces
  abyss: "#050a14",
  shallow: "#101d33",
  line: "#1b2c47",
  foam: "#e8f1ff",
  drift: "#7d93b8",
  driftColorblind: "#dbe5f5",
  hairline: "#7d93b838",
  hairlineColorblind: "#c6d5ec80",

  // Accents
  lumenCyan: "#4de3ff",
  lumenPink: "#ff5d8f",

  // Wash gradients
  washStart: "#0b152600",
  washEnd: "#050a14eb",

  // Default tier palette
  tiers: {
    plankton: "#8fa3c4",
    tooclever: "#ff9f43",
    schooler: "#4de3ff",
    rare: "#ff5252",
    deepcut: "#9d7bff",
    krillion: "#ffd166",
    krillionNotebook: "#c29a2e",
    miss: "#3d4f6e",
    missLit: "#5d739c",
  },

  // High-contrast / colorblind tier palette (:root.colorblind)
  tiersColorblind: {
    plankton: "#d7e1f2",
    tooclever: "#ff7043",
    schooler: "#7deaff",
    rare: "#ff7bac",
    deepcut: "#bfa7ff",
    krillion: "#ffe08a",
    krillionNotebook: "#805600",
    miss: "#a3b6d6",
    missLit: "#b6c8e4",
  },
} as const;

export const TIERS: Record<Exclude<TierId, "miss">, TierDefinition> = {
  plankton: {
    id: "plankton",
    name: "Plankton",
    score: 10,
    emoji: "🫧",
    blurb: "The answer everyone blurts out.",
    depth: 0.08,
    color: COLORS.tiers.plankton,
    colorblindColor: COLORS.tiersColorblind.plankton,
    cssVar: "var(--tier-plankton)",
  },
  tooclever: {
    id: "tooclever",
    name: "Too Clever",
    score: 15,
    emoji: "🤡",
    blurb: "A famously “obscure” pick. Everyone reaches for it.",
    depth: 0.18,
    color: COLORS.tiers.tooclever,
    colorblindColor: COLORS.tiersColorblind.tooclever,
    cssVar: "var(--tier-tooclever)",
  },
  schooler: {
    id: "schooler",
    name: "Schooler",
    score: 30,
    emoji: "🐟",
    blurb: "Solid — swims with the school.",
    depth: 0.36,
    color: COLORS.tiers.schooler,
    colorblindColor: COLORS.tiersColorblind.schooler,
    cssVar: "var(--tier-schooler)",
  },
  rare: {
    id: "rare",
    name: "Rare",
    score: 60,
    emoji: "🦑",
    blurb: "Genuinely uncommon. Nice pull.",
    depth: 0.6,
    color: COLORS.tiers.rare,
    colorblindColor: COLORS.tiersColorblind.rare,
    cssVar: "var(--tier-rare)",
  },
  deepcut: {
    id: "deepcut",
    name: "Deep Cut",
    score: 85,
    emoji: "🏮",
    blurb: "True obscurity. Few go this deep.",
    depth: 0.82,
    color: COLORS.tiers.deepcut,
    colorblindColor: COLORS.tiersColorblind.deepcut,
    cssVar: "var(--tier-deepcut)",
  },
  krillion: {
    id: "krillion",
    name: "One in a LKrillion",
    score: 100,
    emoji: "🌟",
    blurb: "The designated gem. Trench floor.",
    depth: 0.97,
    color: COLORS.tiers.krillion,
    colorblindColor: COLORS.tiersColorblind.krillion,
    cssVar: "var(--tier-krillion)",
  },
};

export const TIERS_BY_DEPTH: TierDefinition[] = Object.values(TIERS).sort(
  (a, b) => b.score - a.score
);

export const SCORE_BANDS: ScoreBand[] = [
  {
    min: 0,
    tier: "plankton",
    range: "0–150",
    verdict: "Plankton. Plenty of ocean left down there.",
  },
  {
    min: 151,
    tier: "schooler",
    range: "151–250",
    verdict: "Schooler. Swimming with the school.",
  },
  {
    min: 251,
    tier: "rare",
    range: "251–350",
    verdict: "Rare. Below the thermocline. Nice.",
  },
  {
    min: 351,
    tier: "deepcut",
    range: "351–449",
    verdict: "Deep cut. Seriously deep dive.",
  },
  {
    min: 450,
    tier: "krillion",
    range: "450+",
    verdict: "One in a LKrillion. Trench dweller. Absurd.",
  },
];

export function bandFor(score: number): ScoreBand {
  return [...SCORE_BANDS].reverse().find((b) => score >= b.min) ?? SCORE_BANDS[0];
}

const TIER_MOTIVATIONS: Record<TierId, string[]> = {
  plankton: [
    "The answer everyone blurts out.",
    "Skimming right near the sunlit surface.",
    "Safe harbor — everyone thought of that one.",
  ],
  tooclever: [
    "A famously “obscure” pick. Everyone reaches for it.",
    "Classic decoy! Half the boat tried that too.",
    "Clever on paper, crowded in the net.",
  ],
  schooler: [
    "Solid — swims with the school.",
    "Steady dive past the first swell.",
    "Cruising the twilight current.",
  ],
  rare: [
    "Genuinely uncommon. Nice pull!",
    "Below the thermocline. Clean find.",
    "Rare! Most divers never think of that.",
  ],
  deepcut: [
    "True obscurity. Few go this deep.",
    "Angler territory — sharp pull!",
    "Deep cut! Barely a ripple on the radar.",
  ],
  krillion: [
    "One in a LKrillion! Trench floor legend.",
    "The designated gem. Pure abyssal gold.",
    "Unbelievable pull — straight to the trench floor!",
  ],
  miss: [
    "never made it onto the reef.",
    "The clock beat you to it.",
    "Nothing landed before the bell.",
  ],
};

const TIER_FACTS: Record<TierId, string[]> = {
  plankton: [
    "Epipelagic zone (0–200m): sunlit water where 90% of marine life crowds.",
    "Plankton drifts with surface currents rather than swimming against them.",
  ],
  tooclever: [
    "Trap picks cluster right below the surface — too famous to be truly rare.",
    "Counter-intuitive popularity: when everyone tries to be clever, it’s crowded.",
  ],
  schooler: [
    "Mesopelagic twilight (200–1,000m): sunlight fades to faint blue.",
    "Fish here migrate upward at dusk to feed and sink back down by dawn.",
  ],
  rare: [
    "Thermocline boundary: water temperature drops sharply with every meter.",
    "Giant squid patrol these cold, dim mid-water layers.",
  ],
  deepcut: [
    "Bathypelagic midnight (1,000–4,000m): zero sunlight reaches here.",
    "Anglerfish lures glow via symbiotic bioluminescent bacteria.",
  ],
  krillion: [
    "Hadal trench floor (6,000m+): crushing pressure, home to the rarest finds.",
    "Only a tiny fraction of players ever surface a One in a LKrillion gem.",
  ],
  miss: [
    "Tip: any valid match beats an empty net when the clock hits zero.",
  ],
};

export function getRevealFeedback(
  tier: TierId,
  seedText: string
): { motivation: string; fact: string } {
  let h = 0;
  for (let i = 0; i < seedText.length; i++) {
    h = (h * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  const motivations = TIER_MOTIVATIONS[tier];
  const facts = TIER_FACTS[tier];
  return {
    motivation: motivations[h % motivations.length],
    fact: facts[(h >>> 3) % facts.length],
  };
}

export const EASING = {
  inOut: "cubic-bezier(.65, 0, .35, 1)",
  out: "cubic-bezier(.22, 1, .36, 1)",
  snap: "cubic-bezier(.34, 1.56, .64, 1)",
} as const;

export const ASSETS = {
  font: "/fonts/VT323-regular.woff2",
  waterBg: "/water-bg.webp",
  krillWriter: "/gen/lexicon/krill-writer-clean.png",
  podium: "/gen/optimized/v1/gauntlet/podium.webp",
  backgrounds: {
    skyUpperClean: "/gen/optimized/v1/bg-sky-upper-clean.webp",
    sky: "/gen/optimized/v1/bg-sky.webp",
    top: "/gen/optimized/v1/bg-top.webp",
    mid: "/gen/optimized/v1/bg-mid.webp",
    trench: "/gen/optimized/v1/bg-trench.webp",
  },
  tiers: {
    krillion: "/tiers/krillion.png",
    krillionGold: "/tiers/krillion-gold.png",
    deepcut: "/tiers/deepcut.png",
    deepcutGold: "/tiers/deepcut-gold.png",
    rare: "/tiers/rare.png",
    rareGold: "/tiers/rare-gold.png",
    schooler: "/tiers/schooler.png",
    schoolerGold: "/tiers/schooler-gold.png",
    tooclever: "/tiers/tooclever.png",
    plankton: "/tiers/plankton.png",
    fossil: "/tiers/fossil-krill.png",
    fossilGold: "/tiers/fossil-krill-gold.png",
    leviathan: "/tiers/leviathan.png",
    leviathanGold: "/tiers/leviathan-gold.png",
    mantis: "/tiers/tiger-mantis.png",
    mantisGold: "/tiers/tiger-mantis-gold.png",
    hackmanite: "/tiers/hackmanite-v2.png",
    hackmaniteGold: "/tiers/hackmanite-gold-v2.png",
    evilKrill: "/tiers/evil-krill-white-v2.png",
    evilKrillGold: "/tiers/evil-krill-gold-v2.png",
    puffer: "/gen/party/puffer-0.png",
  },
  buddyFx: {
    fossilAura: "/buddy-fx/fossil-aura.webp",
    fossilGoldAura: "/buddy-fx/fossil-gold-aura.webp",
    hackmaniteAura: "/buddy-fx/hackmanite-aura.webp",
    hackmaniteGoldAura: "/buddy-fx/hackmanite-gold-aura.webp",
    leviathanAura: "/buddy-fx/leviathan-aura.webp",
    leviathanGoldAura: "/buddy-fx/leviathan-gold-aura.webp",
    mantisAura: "/buddy-fx/mantis-aura.webp",
    mantisGoldAura: "/buddy-fx/mantis-gold-aura.webp",
    glint: "/buddy-fx/glint.webp",
    glintGold: "/buddy-fx/glint-gold.webp",
    glintAbyss: "/buddy-fx/glint-abyss.webp",
    impact: "/buddy-fx/impact.webp",
    impactGold: "/buddy-fx/impact-gold.webp",
    maelstrom: "/buddy-fx/maelstrom.webp",
    maelstromGold: "/buddy-fx/maelstrom-gold.webp",
    wisps: "/buddy-fx/wisps.webp",
    wispsGold: "/buddy-fx/wisps-gold.webp",
  },
  cards: {
    classic: "/gen/optimized/v1/cards/classic.webp",
    geography: "/gen/optimized/v1/cards/geography.webp",
    lexicon: "/gen/optimized/v1/cards/lexicon.webp",
    movies: "/gen/optimized/v1/cards/movies.webp",
    sports: "/gen/optimized/v1/cards/sports.webp",
  },
} as const;

/**
 * Krillion synthesizes all SFX procedurally via Web Audio API (no MP3/WAV files).
 * Default master gain = 0.75 * (!muted).
 */
export const AUDIO_CONFIG = {
  MASTER_GAIN: 0.75,
  ENVELOPE_FLOOR: 1e-4,
  DEFAULT_ATTACK_S: 0.005,
} as const;
