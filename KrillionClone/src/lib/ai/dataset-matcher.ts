import { and, desc, eq, gte, like, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { refMovies, refPlaces, refWikidata } from "@/lib/db/schema";
import { TIERS, TierId } from "@/lib/game/constants";
import {
  damerauLevenshtein,
  getCandidateAcronyms,
  getCandidateSegments,
  normalizeAnswer,
  normalizeRoman,
} from "@/lib/game/normalize";
import { getOrSet } from "@/lib/cache/cache";

export interface DatasetMatchResult {
  tier: Exclude<TierId, "miss">;
  score: number;
  matchedCanonical: string;
  wasFuzzy: boolean;
}

const WIKIDATA_CATEGORY_ALIASES: Record<string, string> = {
  dog_breed: "dog_breed",
  dog_breeds: "dog_breed",
  dogs: "dog_breed",
  dog: "dog_breed",
  canine_breed: "dog_breed",
  canine_breeds: "dog_breed",
  chemical_element: "chemical_element",
  chemical_elements: "chemical_element",
  element: "chemical_element",
  elements: "chemical_element",
  periodic_element: "chemical_element",
  periodic_elements: "chemical_element",
  periodic_table: "chemical_element",
  instrument: "instrument",
  instruments: "instrument",
  musical_instrument: "instrument",
  musical_instruments: "instrument",
  anime: "anime",
  animes: "anime",
  anime_series: "anime",
  anime_shows: "anime",
  olympic_gold_medalist: "olympic_gold_medalist",
  olympic_gold_medalists: "olympic_gold_medalist",
  olympic_medalist: "olympic_gold_medalist",
  olympic_medalists: "olympic_gold_medalist",
  gold_medalist: "olympic_gold_medalist",
  gold_medalists: "olympic_gold_medalist",
  pokemon: "pokemon",
  pokemons: "pokemon",
  pokemon_species: "pokemon",
  musical_artist: "musical_artist",
  musical_artists: "musical_artist",
  classic_novel: "classic_novel",
  classic_novels: "classic_novel",
  mythical_creature: "mythical_creature",
  mythical_creatures: "mythical_creature",
  mammal: "mammal",
  mammals: "mammal",
  constellation: "constellation",
  constellations: "constellation",
};

export function normalizeWikidataCategory(raw: string): string {
  const slug = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
  if (!slug) return "";
  return WIKIDATA_CATEGORY_ALIASES[slug] ?? slug;
}

function normalizeFilterToken(val: unknown): string {
  if (typeof val !== "string" && typeof val !== "number") return "";
  return String(val)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function parseParamsJson(
  paramsJson: string | null | undefined
): Record<string, unknown> {
  if (!paramsJson) return {};
  try {
    const parsed: unknown = JSON.parse(paramsJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function parseAliasesJson(aliasesJson: string | undefined): string[] {
  if (!aliasesJson) return [];
  try {
    const parsed: unknown = JSON.parse(aliasesJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is string => typeof a === "string" && a.trim().length > 0);
  } catch {
    return [];
  }
}

export function tierFromPercentile(
  rankIndexZeroBased: number,
  totalCount: number
): Exclude<TierId, "miss"> {
  if (totalCount <= 0) return "plankton";
  if (totalCount === 1) return "krillion";

  // Reverse-cascade guarantees: last item is always Krillion (trench-floor obscurity)
  if (rankIndexZeroBased === totalCount - 1) return "krillion";

  // For small pools (< 20 items), assign exact index slots to guarantee all 6 tiers exist
  if (totalCount < 20) {
    if (rankIndexZeroBased === 0) return "plankton";
    if (rankIndexZeroBased === 1) return "tooclever"; // False obscurity trap
    const deepCutFloor = Math.max(totalCount - 3, 3);
    if (rankIndexZeroBased >= deepCutFloor) return "deepcut";
    const rareFloor = Math.max(Math.floor(totalCount * 0.5), 2);
    if (rankIndexZeroBased >= rareFloor) return "rare";
    return "schooler";
  }

  // Proportional percentile scaling for medium/large pools (>= 20 items)
  const pct = rankIndexZeroBased / totalCount;
  if (rankIndexZeroBased === 0 || pct < 0.03) return "plankton";
  if (rankIndexZeroBased === 1 || pct < 0.08) return "tooclever";
  if (pct < 0.30) return "schooler";
  if (pct < 0.70) return "rare";
  if (pct < 0.95) return "deepcut";
  return "krillion";
}

interface IndexedDatasetRow {
  row: { canonical: string; normalized: string; aliasesJson?: string };
  index: number;
  aliases: string[];
  normAliases: string[];
}

interface IndexedDatasetBank {
  expiresAt: number;
  totalCount: number;
  exactMap: Map<string, IndexedDatasetRow>;
  aliasMap: Map<string, IndexedDatasetRow>;
  romanMap: Map<string, IndexedDatasetRow>;
  parsedRows: IndexedDatasetRow[];
}

const datasetBankCache = new Map<string, IndexedDatasetBank>();
const DATASET_BANK_TTL_MS = 300_000;

function buildIndexedDatasetBank(
  rows: { canonical: string; normalized: string; aliasesJson?: string }[]
): IndexedDatasetBank {
  const exactMap = new Map<string, IndexedDatasetRow>();
  const aliasMap = new Map<string, IndexedDatasetRow>();
  const romanMap = new Map<string, IndexedDatasetRow>();
  const parsedRows: IndexedDatasetRow[] = new Array(rows.length);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const aliases = parseAliasesJson(r.aliasesJson);
    const normAliases = aliases
      .map((a) => normalizeAnswer(a))
      .filter((na) => na.length > 0);
    const entry: IndexedDatasetRow = { row: r, index: i, aliases, normAliases };
    parsedRows[i] = entry;

    if (r.normalized && !exactMap.has(r.normalized)) {
      exactMap.set(r.normalized, entry);
    }
    const rRoman = normalizeRoman(r.normalized);
    if (rRoman && !romanMap.has(rRoman)) {
      romanMap.set(rRoman, entry);
    }
    for (const na of normAliases) {
      if (!aliasMap.has(na) && !exactMap.has(na)) {
        aliasMap.set(na, entry);
      }
    }
  }

  return {
    expiresAt: Date.now() + DATASET_BANK_TTL_MS,
    totalCount: rows.length,
    exactMap,
    aliasMap,
    romanMap,
    parsedRows,
  };
}

function findBestCandidateFromBank(
  norm: string,
  bank: IndexedDatasetBank
): { row: { canonical: string; normalized: string; aliasesJson?: string }; index: number; wasFuzzy: boolean } | null {
  // 1. O(1) exact and alias lookups
  const exact = bank.exactMap.get(norm);
  if (exact) return { row: exact.row, index: exact.index, wasFuzzy: false };

  const alias = bank.aliasMap.get(norm);
  if (alias) return { row: alias.row, index: alias.index, wasFuzzy: false };

  // 2. O(1) Roman numeral equivalence lookup
  const normRoman = normalizeRoman(norm);
  const romanHit = bank.romanMap.get(normRoman);
  if (romanHit) return { row: romanHit.row, index: romanHit.index, wasFuzzy: true };

  // 3. Subtitle / Segment match
  const parsedRows = bank.parsedRows;
  for (let i = 0; i < parsedRows.length; i++) {
    const { row: r } = parsedRows[i];
    const segments = getCandidateSegments(r.canonical);
    for (const seg of segments) {
      const segNorm = normalizeAnswer(seg);
      const segRoman = normalizeRoman(segNorm);
      if (segNorm === norm || segRoman === normRoman) {
        return { row: r, index: i, wasFuzzy: true };
      }
      if (
        Math.abs(segRoman.length - normRoman.length) <= 1 &&
        segRoman.length >= 5
      ) {
        const dist = damerauLevenshtein(normRoman, segRoman);
        if (dist <= 1) {
          return { row: r, index: i, wasFuzzy: true };
        }
      }
    }
  }

  // 4. Acronym match
  const normCompact = norm.replace(/\s+/g, "");
  if (normCompact.length >= 2 && normCompact.length <= 7) {
    for (let i = 0; i < parsedRows.length; i++) {
      const { row: r, aliases } = parsedRows[i];
      const acronyms = getCandidateAcronyms(r.canonical);
      for (const acr of acronyms) {
        if (acr.replace(/\s+/g, "") === normCompact) {
          return { row: r, index: i, wasFuzzy: true };
        }
      }
      for (const a of aliases) {
        for (const acr of getCandidateAcronyms(a)) {
          if (acr.replace(/\s+/g, "") === normCompact) {
            return { row: r, index: i, wasFuzzy: true };
          }
        }
      }
    }
  }

  // 5. Damerau-Levenshtein fuzzy match
  if (norm.length < 3) return null;
  const maxDist = norm.length >= 8 ? 2 : 1;
  let best: { row: { canonical: string; normalized: string; aliasesJson?: string }; index: number; dist: number } | null = null;

  for (let i = 0; i < parsedRows.length; i++) {
    const { row: r, normAliases } = parsedRows[i];
    if (Math.abs(r.normalized.length - norm.length) <= maxDist) {
      const dist = damerauLevenshtein(norm, r.normalized);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { row: r, index: i, dist };
      }
    }
    for (const na of normAliases) {
      if (na.length < 3) continue;
      if (Math.abs(na.length - norm.length) > maxDist) continue;
      const dist = damerauLevenshtein(norm, na);
      if (dist <= maxDist && (!best || dist < best.dist)) {
        best = { row: r, index: i, dist };
      }
    }
  }

  return best ? { row: best.row, index: best.index, wasFuzzy: true } : null;
}

async function queryDatasetLabels(
  templateKey: string,
  paramsJson: string | null | undefined
): Promise<{ canonical: string; normalized: string; aliasesJson?: string }[]> {
  const params = parseParamsJson(paramsJson);

  if (templateKey === "imdb_movie") {
    const conds = [];
    if (params.titleType)
      conds.push(eq(refMovies.titleType, String(params.titleType)));
    if (params.minYear)
      conds.push(gte(refMovies.startYear, Number(params.minYear)));
    if (params.maxYear)
      conds.push(lte(refMovies.startYear, Number(params.maxYear)));
    if (params.minVotes)
      conds.push(gte(refMovies.numVotes, Number(params.minVotes)));
    if (params.genre)
      conds.push(like(refMovies.genres, `%${String(params.genre)}%`));

    let rows = await db
      .select()
      .from(refMovies)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(refMovies.numVotes));

    const ch = normalizeFilterToken(params.containsLetter);
    if (ch) {
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    const sw = normalizeFilterToken(params.startsWith);
    if (sw) {
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    return rows.map((r) => ({
      canonical: r.title,
      normalized: r.normalized,
    }));
  }

  if (templateKey === "geo_place") {
    const conds = [];
    if (params.kind) conds.push(eq(refPlaces.kind, String(params.kind)));
    if (params.region) conds.push(eq(refPlaces.region, String(params.region)));

    let rows = await db
      .select()
      .from(refPlaces)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(refPlaces.population));

    const ch = normalizeFilterToken(params.containsLetter);
    if (ch) {
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    const sw = normalizeFilterToken(params.startsWith);
    if (sw) {
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    return rows.map((r) => ({
      canonical: r.name,
      normalized: r.normalized,
      aliasesJson: r.aliasesJson,
    }));
  }

  if (templateKey === "wikidata_category") {
    const category = normalizeWikidataCategory(String(params.category ?? ""));
    if (!category) return [];

    let rows = await db
      .select()
      .from(refWikidata)
      .where(eq(refWikidata.category, category))
      .orderBy(desc(refWikidata.sitelinks));

    const ch = normalizeFilterToken(params.containsLetter);
    if (ch) {
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    const sw = normalizeFilterToken(params.startsWith);
    if (sw) {
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    return rows.map((r) => ({
      canonical: r.label,
      normalized: r.normalized,
      aliasesJson: r.aliasesJson,
    }));
  }

  return [];
}

export async function matchDatasetPrompt(
  templateKey: string | null | undefined,
  paramsJson: string | null | undefined,
  rawAnswer: string
): Promise<DatasetMatchResult | null> {
  if (!templateKey) return null;
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) return null;

  const cacheKey = `dataset:rows:${templateKey}:${paramsJson ?? ""}`;
  let bank = datasetBankCache.get(cacheKey);
  if (!bank || bank.expiresAt <= Date.now()) {
    const rows = await getOrSet(cacheKey, 300, () =>
      queryDatasetLabels(templateKey, paramsJson)
    );
    bank = buildIndexedDatasetBank(rows);
    datasetBankCache.set(cacheKey, bank);
  }
  if (bank.totalCount === 0) return null;

  const hit = findBestCandidateFromBank(norm, bank);
  if (!hit) return null;

  const tier = tierFromPercentile(hit.index, bank.totalCount);
  return {
    tier,
    score: TIERS[tier].score,
    matchedCanonical: hit.row.canonical,
    wasFuzzy: hit.wasFuzzy,
  };
}

export interface RevealExampleEntry {
  canonical: string;
  tier: string;
  score: number;
}

export interface DatasetRevealExamples {
  krillionGems: RevealExampleEntry[];
  deepCuts: RevealExampleEntry[];
  rare: RevealExampleEntry[];
  schooler: RevealExampleEntry[];
  plankton: RevealExampleEntry[];
}

export function buildRevealExamplesFromRows(
  rows: { canonical: string }[]
): DatasetRevealExamples {
  if (rows.length === 0) {
    return {
      krillionGems: [],
      deepCuts: [],
      rare: [],
      schooler: [],
      plankton: [],
    };
  }

  const buckets: DatasetRevealExamples = {
    krillionGems: [],
    deepCuts: [],
    rare: [],
    schooler: [],
    plankton: [],
  };

  const n = rows.length;
  for (let i = 0; i < n; i++) {
    const tier = tierFromPercentile(i, n);
    const entry: RevealExampleEntry = {
      canonical: rows[i].canonical,
      tier,
      score: TIERS[tier].score,
    };

    if (tier === "krillion") {
      if (buckets.krillionGems.length < 1) buckets.krillionGems.push(entry);
    } else if (tier === "deepcut") {
      if (buckets.deepCuts.length < 5) buckets.deepCuts.push(entry);
    } else if (tier === "rare") {
      if (buckets.rare.length < 5) buckets.rare.push(entry);
    } else if (tier === "schooler") {
      if (buckets.schooler.length < 5) buckets.schooler.push(entry);
    } else if (tier === "plankton") {
      if (buckets.plankton.length < 5) buckets.plankton.push(entry);
    }
  }

  return buckets;
}

export async function getDatasetRevealExamples(
  templateKey: string | null | undefined,
  paramsJson: string | null | undefined
): Promise<DatasetRevealExamples> {
  if (!templateKey) {
    return buildRevealExamplesFromRows([]);
  }

  const cacheKey = `reveal:dataset:${templateKey}:${paramsJson ?? ""}`;

  return getOrSet(cacheKey, 86400, async () => {
    const rows = await queryDatasetLabels(templateKey, paramsJson);
    return buildRevealExamplesFromRows(rows);
  });
}
