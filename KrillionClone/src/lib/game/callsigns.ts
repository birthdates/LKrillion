export interface CallsignDefinition {
  key: string;
  name: string;
  category: "bounty" | "crew";
  threshold: number;
  description: string;
  color: string;
}

export const CALLSIGNS: Record<string, CallsignDefinition> = {
  // Bounty Hunter Progression (Individual Lifetime Bounties)
  deckhand: {
    key: "deckhand",
    name: "Deckhand",
    category: "bounty",
    threshold: 3,
    description: "Completed 3 bounty contracts on the Bounty Board.",
    color: "#7d93b8", // Drift slate
  },
  echo_diver: {
    key: "echo_diver",
    name: "Echo Diver",
    category: "bounty",
    threshold: 10,
    description: "Completed 10 bounty contracts on the Bounty Board.",
    color: "#4de3ff", // Lumen cyan
  },
  trench_stalker: {
    key: "trench_stalker",
    name: "Trench Stalker",
    category: "bounty",
    threshold: 25,
    description: "Completed 25 bounty contracts on the Bounty Board.",
    color: "#4de3ff", // Lumen cyan
  },
  abyss_raider: {
    key: "abyss_raider",
    name: "Abyss Raider",
    category: "bounty",
    threshold: 50,
    description: "Completed 50 bounty contracts on the Bounty Board.",
    color: "#9d7bff", // Deep violet
  },
  one_in_a_million: {
    key: "one_in_a_million",
    name: "One in a Million",
    category: "bounty",
    threshold: 100,
    description: "Completed 100 bounty contracts on the Bounty Board.",
    color: "#ffd166", // Abyssal gold
  },

  // Flotilla Depth Progression (Crew Weekly Collective Depth)
  flotilla_ace: {
    key: "flotilla_ace",
    name: "Flotilla Ace",
    category: "crew",
    threshold: 25_000,
    description: "Your crew reached the Sunlit Shelf (25,000m) in a single week.",
    color: "#4de3ff", // Lumen cyan
  },
  pelagic_vanguard: {
    key: "pelagic_vanguard",
    name: "Pelagic Vanguard",
    category: "crew",
    threshold: 75_000,
    description: "Your crew reached the Twilight Drop (75,000m) in a single week.",
    color: "#4de3ff", // Lumen cyan
  },
  trench_kraken: {
    key: "trench_kraken",
    name: "Trench Kraken",
    category: "crew",
    threshold: 150_000,
    description: "Your crew reached the Midnight Trench (150,000m) in a single week.",
    color: "#ff5d8f", // Lumen pink
  },
  leviathan_swarm: {
    key: "leviathan_swarm",
    name: "Leviathan Swarm",
    category: "crew",
    threshold: 300_000,
    description: "Your crew reached the Hadal Floor (300,000m) in a single week.",
    color: "#ffd166", // Abyssal gold
  },
};

export const BOUNTY_CALLSIGNS = Object.values(CALLSIGNS)
  .filter((c) => c.category === "bounty")
  .sort((a, b) => a.threshold - b.threshold);

export const CREW_CALLSIGNS = Object.values(CALLSIGNS)
  .filter((c) => c.category === "crew")
  .sort((a, b) => a.threshold - b.threshold);

export function getCallsign(key: string | null | undefined): CallsignDefinition | null {
  if (!key) return null;
  return CALLSIGNS[key] ?? null;
}

export function formatCallsignLabel(keyOrName: string): string {
  const def = CALLSIGNS[keyOrName];
  return (def ? def.name : keyOrName.replace(/_/g, " ")).toUpperCase();
}
