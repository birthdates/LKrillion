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

function findBestCandidate<
  T extends { normalized: string; canonical: string; aliasesJson?: string }
>(
  norm: string,
  rows: T[]
): { row: T; index: number; wasFuzzy: boolean } | null {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.normalized === norm) {
      return { row: r, index: i, wasFuzzy: false };
    }
    if (r.aliasesJson) {
      const aliases: string[] = JSON.parse(r.aliasesJson || "[]");
      for (const a of aliases) {
        if (normalizeAnswer(a) === norm) {
          return { row: r, index: i, wasFuzzy: false };
        }
      }
    }
  }

  // Subtitle / Segment match & Roman numeral equivalence for dataset entries
  const normRoman = normalizeRoman(norm);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (normalizeRoman(r.normalized) === normRoman) {
      return { row: r, index: i, wasFuzzy: true };
    }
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

  // Acronym match for dataset entries (e.g. "car" -> "Central African Republic", "lotr" -> "The Lord of the Rings")
  const normCompact = norm.replace(/\s+/g, "");
  if (normCompact.length >= 2 && normCompact.length <= 7) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const acronyms = getCandidateAcronyms(r.canonical);
      for (const acr of acronyms) {
        if (acr.replace(/\s+/g, "") === normCompact) {
          return { row: r, index: i, wasFuzzy: true };
        }
      }
      if (r.aliasesJson) {
        const aliases: string[] = JSON.parse(r.aliasesJson || "[]");
        for (const a of aliases) {
          for (const acr of getCandidateAcronyms(a)) {
            if (acr.replace(/\s+/g, "") === normCompact) {
              return { row: r, index: i, wasFuzzy: true };
            }
          }
        }
      }
    }
  }

  if (norm.length < 3) return null;
  const maxDist = norm.length >= 8 ? 2 : 1;
  let best: { row: T; index: number; dist: number } | null = null;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (Math.abs(r.normalized.length - norm.length) > maxDist) continue;
    const dist = damerauLevenshtein(norm, r.normalized);
    if (dist <= maxDist) {
      if (!best || dist < best.dist) {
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
  const params = paramsJson
    ? (JSON.parse(paramsJson) as Record<string, unknown>)
    : {};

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

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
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

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    if (params.startsWith) {
      const sw = String(params.startsWith).toLowerCase();
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    return rows.map((r) => ({
      canonical: r.name,
      normalized: r.normalized,
      aliasesJson: r.aliasesJson,
    }));
  }

  if (templateKey === "wikidata_category") {
    const category = String(params.category ?? "");
    if (!category) return [];

    let rows = await db
      .select()
      .from(refWikidata)
      .where(eq(refWikidata.category, category))
      .orderBy(desc(refWikidata.sitelinks));

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    if (params.startsWith) {
      const sw = String(params.startsWith).toLowerCase();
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

  const rows = await queryDatasetLabels(templateKey, paramsJson);
  if (rows.length === 0) return null;

  const hit = findBestCandidate(norm, rows);
  if (!hit) return null;

  const tier = tierFromPercentile(hit.index, rows.length);
  return {
    tier,
    score: TIERS[tier].score,
    matchedCanonical: hit.row.canonical,
    wasFuzzy: hit.wasFuzzy,
  };
}

export async function getDatasetRevealExamples(
  templateKey: string | null | undefined,
  paramsJson: string | null | undefined
): Promise<{
  krillionGems: { canonical: string; tier: string; score: number }[];
  deepCuts: { canonical: string; tier: string; score: number }[];
  rare: { canonical: string; tier: string; score: number }[];
  schooler: { canonical: string; tier: string; score: number }[];
  plankton: { canonical: string; tier: string; score: number }[];
}> {
  if (!templateKey) {
    return {
      krillionGems: [],
      deepCuts: [],
      rare: [],
      schooler: [],
      plankton: [],
    };
  }

  const cacheKey = `reveal:dataset:${templateKey}:${paramsJson ?? ""}`;

  return getOrSet(cacheKey, 86400, async () => {
    const rows = await queryDatasetLabels(templateKey, paramsJson);
    if (rows.length === 0) {
      return {
        krillionGems: [],
        deepCuts: [],
        rare: [],
        schooler: [],
        plankton: [],
      };
    }

    const n = rows.length;
    const planktonEnd = Math.max(1, Math.floor(n * 0.02));
    const schoolerStart = Math.min(n - 1, Math.floor(n * 0.06));
    const rareStart = Math.min(n - 1, Math.floor(n * 0.25));
    const deepCutStart = Math.min(n - 1, Math.floor(n * 0.65));
    const krillionStart = Math.min(n - 1, Math.floor(n * 0.95));

    return {
      krillionGems: rows.slice(krillionStart, krillionStart + 1).map((r) => ({
        canonical: r.canonical,
        tier: "krillion",
        score: 100,
      })),
      deepCuts: rows.slice(deepCutStart, deepCutStart + 5).map((r) => ({
        canonical: r.canonical,
        tier: "deepcut",
        score: 85,
      })),
      rare: rows.slice(rareStart, rareStart + 5).map((r) => ({
        canonical: r.canonical,
        tier: "rare",
        score: 60,
      })),
      schooler: rows.slice(schoolerStart, schoolerStart + 5).map((r) => ({
        canonical: r.canonical,
        tier: "schooler",
        score: 30,
      })),
      plankton: rows.slice(0, Math.min(5, planktonEnd)).map((r) => ({
        canonical: r.canonical,
        tier: "plankton",
        score: 10,
      })),
    };
  });
}
