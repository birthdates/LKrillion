import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { refMovies, refPlaces, refWikidata } from "@/lib/db/schema";
import { createHttpClient, type HttpClient } from "./http-client";
import { buildNotableMovies } from "./movies";
import { fetchAndBuildPlaces } from "./places";
import type {
  CategorySyncResult,
  DatasetTarget,
  DatasetWriter,
  FetchLike,
  RefMovieRecord,
  RefPlaceRecord,
  RefWikidataRecord,
  SleepLike,
  SyncOptions,
  SyncSummary,
} from "./types";
import {
  fetchWikidataCategory,
  WIKIDATA_CATEGORY_ORDER,
} from "./wikidata";

const VALID_TARGETS = new Set<DatasetTarget>(["places", "movies", "wikidata", "all"]);

export function parseSyncCliArgs(argv: string[]): SyncOptions {
  let only: DatasetTarget = "all";
  let categories: string[] | undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i].trim();
    if (!arg) continue;

    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }

    if (arg.startsWith("--only=")) {
      const val = arg.slice("--only=".length).trim() as DatasetTarget;
      if (!VALID_TARGETS.has(val)) {
        throw new Error(
          `Invalid --only value "${val}". Expected one of: places, movies, wikidata, all`
        );
      }
      only = val;
      continue;
    }

    if (arg === "--only") {
      const next = argv[++i]?.trim() as DatasetTarget | undefined;
      if (!next || !VALID_TARGETS.has(next)) {
        throw new Error(
          `Invalid --only value "${next ?? ""}". Expected one of: places, movies, wikidata, all`
        );
      }
      only = next;
      continue;
    }

    if (arg.startsWith("--category=")) {
      const raw = arg.slice("--category=".length);
      const parsed = raw
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (parsed.length === 0) {
        throw new Error("--category requires at least one category name");
      }
      categories = parsed;
      continue;
    }

    if (arg === "--category") {
      const next = argv[++i];
      const parsed = (next ?? "")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      if (parsed.length === 0) {
        throw new Error("--category requires at least one category name");
      }
      categories = parsed;
      continue;
    }

    throw new Error(`Unknown CLI flag: "${arg}"`);
  }

  return {
    only,
    categories,
    dryRun,
    continueOnError: true,
  };
}

export function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    map.set(getKey(item), item);
  }
  return Array.from(map.values());
}

export function chunkArray<T>(items: T[], chunkSize = 100): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, chunkSize);
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function createDrizzleDatasetWriter(chunkSize = 100): DatasetWriter {
  return {
    async upsertPlaces(records: RefPlaceRecord[]): Promise<number> {
      const deduped = dedupeByKey(records, (r) => r.id);
      for (const chunk of chunkArray(deduped, chunkSize)) {
        await db
          .insert(refPlaces)
          .values(chunk)
          .onConflictDoUpdate({
            target: refPlaces.id,
            set: {
              kind: sql`excluded.kind`,
              name: sql`excluded.name`,
              normalized: sql`excluded.normalized`,
              aliasesJson: sql`excluded.aliases_json`,
              region: sql`excluded.region`,
              population: sql`excluded.population`,
            },
          });
      }
      return deduped.length;
    },

    async upsertMovies(records: RefMovieRecord[]): Promise<number> {
      const deduped = dedupeByKey(records, (r) => r.tconst);
      for (const chunk of chunkArray(deduped, chunkSize)) {
        await db
          .insert(refMovies)
          .values(chunk)
          .onConflictDoUpdate({
            target: refMovies.tconst,
            set: {
              title: sql`excluded.title`,
              normalized: sql`excluded.normalized`,
              titleType: sql`excluded.title_type`,
              startYear: sql`excluded.start_year`,
              genres: sql`excluded.genres`,
              numVotes: sql`excluded.num_votes`,
              averageRating: sql`excluded.average_rating`,
            },
          });
      }
      return deduped.length;
    },

    async upsertWikidata(records: RefWikidataRecord[]): Promise<number> {
      const deduped = dedupeByKey(records, (r) => r.id);
      for (const chunk of chunkArray(deduped, chunkSize)) {
        await db
          .insert(refWikidata)
          .values(chunk)
          .onConflictDoUpdate({
            target: refWikidata.id,
            set: {
              category: sql`excluded.category`,
              label: sql`excluded.label`,
              normalized: sql`excluded.normalized`,
              aliasesJson: sql`excluded.aliases_json`,
              sitelinks: sql`excluded.sitelinks`,
            },
          });
      }
      return deduped.length;
    },
  };
}

export interface RunSyncDeps {
  client?: HttpClient;
  fetchImpl?: FetchLike;
  sleepImpl?: SleepLike;
  writer?: DatasetWriter;
  logger?: (msg: string) => void;
}

export async function runDatasetSync(
  options: SyncOptions,
  deps: RunSyncDeps = {}
): Promise<SyncSummary> {
  const log = deps.logger ?? ((msg: string) => console.info(msg));
  const client =
    deps.client ??
    createHttpClient({
      fetchImpl: deps.fetchImpl,
      sleepImpl: deps.sleepImpl,
    });
  const writer: DatasetWriter | null = options.dryRun
    ? null
    : (deps.writer ?? createDrizzleDatasetWriter());

  const runPlaces = options.only === "all" || options.only === "places";
  const runMovies = options.only === "all" || options.only === "movies";
  const runWikidata = options.only === "all" || options.only === "wikidata";

  const summary: SyncSummary = {
    places: { countries: 0, capitals: 0, upserted: 0, skipped: !runPlaces },
    movies: { count: 0, upserted: 0, skipped: !runMovies },
    wikidata: [],
    dryRun: options.dryRun,
  };

  if (runPlaces) {
    log("🌍 Syncing Geography & Capital Cities (ref_places)...");
    try {
      const { records, countriesCount, capitalsCount } = await fetchAndBuildPlaces(client);
      const upserted = writer ? await writer.upsertPlaces(records) : 0;
      summary.places = {
        countries: countriesCount,
        capitals: capitalsCount,
        upserted,
        skipped: false,
      };
      log(
        `   ${options.dryRun ? "[DRY-RUN] Built" : "✅ Synced"} ${countriesCount} countries and ${capitalsCount} capitals (${records.length} rows, upserted: ${upserted}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!options.continueOnError) {
        throw err;
      }
      summary.places = {
        countries: 0,
        capitals: 0,
        upserted: 0,
        skipped: false,
        error: msg,
      };
      log(`   ❌ places: failed (${msg})`);
    }
  }

  if (runMovies) {
    log("🎬 Syncing Curated IMDb Movies (ref_movies)...");
    const movies = buildNotableMovies();
    const upserted = writer ? await writer.upsertMovies(movies) : 0;
    summary.movies = {
      count: movies.length,
      upserted,
      skipped: false,
    };
    log(
      `   ${options.dryRun ? "[DRY-RUN] Built" : "✅ Synced"} ${movies.length} movies (upserted: ${upserted}).`
    );
  }

  if (runWikidata) {
    const categories =
      options.categories && options.categories.length > 0
        ? options.categories
        : [...WIKIDATA_CATEGORY_ORDER];

    log(`📚 Syncing Reference Categories (ref_wikidata): ${categories.join(", ")}...`);
    for (const category of categories) {
      try {
        const { records, result } = await fetchWikidataCategory(category, client);
        const deduped = dedupeByKey(records, (r) => r.id);
        const upserted = writer ? await writer.upsertWikidata(deduped) : 0;

        const fullResult: CategorySyncResult = {
          ...result,
          valid: deduped.length,
          upserted,
        };
        summary.wikidata.push(fullResult);

        const modeTag = options.dryRun ? "[DRY-RUN]" : "✅";
        const fbTag = fullResult.usedFallback ? " [FALLBACK]" : "";
        log(
          `   ${modeTag} ${category}${fbTag}: source=${fullResult.source}, fetched=${fullResult.fetched}, valid=${fullResult.valid}, upserted=${fullResult.upserted} | sample=[${fullResult.sampleLabels.join(", ")}]`
        );
        if (fullResult.error) {
          log(`      ⚠️ note: ${fullResult.error}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!options.continueOnError) {
          throw err;
        }
        summary.wikidata.push({
          category,
          source: "error",
          fetched: 0,
          valid: 0,
          upserted: 0,
          usedFallback: false,
          error: msg,
          sampleLabels: [],
        });
        log(`   ❌ ${category}: failed (${msg})`);
      }
    }
  }

  return summary;
}
