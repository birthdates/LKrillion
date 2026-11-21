import { and, desc, eq, gte, like, lte } from "drizzle-orm";
import { db } from "./db";
import { refMovies, refPlaces, refWikidata } from "./db/schema";
import { TIERS, TierId } from "./constants";
import { damerauLevenshtein, normalizeAnswer } from "./normalize";

export interface DatasetMatchResult {
  tier: Exclude<TierId, "miss">;
  score: number;
  matchedCanonical: string;
  wasFuzzy: boolean;
}

function tierFromPercentile(rankIndexZeroBased: number, totalCount: number): Exclude<TierId, "miss"> {
  if (totalCount <= 1) return "krillion";
  const pct = rankIndexZeroBased / totalCount; // 0 = most popular, 1 = least popular
  if (pct < 0.02) return "plankton";
  if (pct < 0.06) return "tooclever";
  if (pct < 0.25) return "schooler";
  if (pct < 0.65) return "rare";
  if (pct < 0.95) return "deepcut";
  return "krillion";
}

function findBestCandidate<T extends { normalized: string; aliasesJson?: string }>(
  norm: string,
  rows: T[]
): { row: T; index: number; wasFuzzy: boolean } | null {
  // 1. Exact normalized or alias match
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

  // 2. Damerau-Levenshtein fuzzy match (>= 5 chars)
  if (norm.length < 5) return null;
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

export async function matchDatasetPrompt(
  templateKey: string | null | undefined,
  paramsJson: string | null | undefined,
  rawAnswer: string
): Promise<DatasetMatchResult | null> {
  if (!templateKey) return null;
  const norm = normalizeAnswer(rawAnswer);
  if (!norm) return null;

  const params = paramsJson ? (JSON.parse(paramsJson) as Record<string, unknown>) : {};

  if (templateKey === "imdb_movie") {
    const conds = [];
    if (params.titleType) conds.push(eq(refMovies.titleType, String(params.titleType)));
    if (params.minYear) conds.push(gte(refMovies.startYear, Number(params.minYear)));
    if (params.maxYear) conds.push(lte(refMovies.startYear, Number(params.maxYear)));
    if (params.minVotes) conds.push(gte(refMovies.numVotes, Number(params.minVotes)));
    if (params.genre) conds.push(like(refMovies.genres, `%${String(params.genre)}%`));

    let rows = await db
      .select()
      .from(refMovies)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(refMovies.numVotes))
      .all();

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    if (rows.length === 0) return null;

    const hit = findBestCandidate(norm, rows);
    if (!hit) return null;
    const tier = tierFromPercentile(hit.index, rows.length);
    return {
      tier,
      score: TIERS[tier].score,
      matchedCanonical: hit.row.title,
      wasFuzzy: hit.wasFuzzy,
    };
  }

  if (templateKey === "geo_place") {
    const conds = [];
    if (params.kind) conds.push(eq(refPlaces.kind, String(params.kind)));
    if (params.region) conds.push(eq(refPlaces.region, String(params.region)));

    let rows = await db
      .select()
      .from(refPlaces)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(refPlaces.population))
      .all();

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    if (params.startsWith) {
      const sw = String(params.startsWith).toLowerCase();
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    if (rows.length === 0) return null;

    const hit = findBestCandidate(norm, rows);
    if (!hit) return null;
    const tier = tierFromPercentile(hit.index, rows.length);
    return {
      tier,
      score: TIERS[tier].score,
      matchedCanonical: hit.row.name,
      wasFuzzy: hit.wasFuzzy,
    };
  }

  if (templateKey === "wikidata_category") {
    const category = String(params.category ?? "");
    if (!category) return null;

    let rows = await db
      .select()
      .from(refWikidata)
      .where(eq(refWikidata.category, category))
      .orderBy(desc(refWikidata.sitelinks))
      .all();

    if (params.containsLetter) {
      const ch = String(params.containsLetter).toLowerCase();
      rows = rows.filter((r) => r.normalized.includes(ch));
    }
    if (params.startsWith) {
      const sw = String(params.startsWith).toLowerCase();
      rows = rows.filter((r) => r.normalized.startsWith(sw));
    }
    if (rows.length === 0) return null;

    const hit = findBestCandidate(norm, rows);
    if (!hit) return null;
    const tier = tierFromPercentile(hit.index, rows.length);
    return {
      tier,
      score: TIERS[tier].score,
      matchedCanonical: hit.row.label,
      wasFuzzy: hit.wasFuzzy,
    };
  }

  return null;
}
