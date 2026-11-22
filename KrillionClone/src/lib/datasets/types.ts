export type DatasetTarget = "places" | "movies" | "wikidata" | "all";

export interface RefWikidataRecord {
  id: string;
  category: string;
  label: string;
  normalized: string;
  aliasesJson: string;
  sitelinks: number;
}

export interface RefPlaceRecord {
  id: string;
  kind: string;
  name: string;
  normalized: string;
  aliasesJson: string;
  region: string;
  population: number;
}

export interface RefMovieRecord {
  tconst: string;
  title: string;
  normalized: string;
  titleType: string;
  startYear: number | null;
  genres: string;
  numVotes: number;
  averageRating: number;
}

export interface SyncOptions {
  only: DatasetTarget;
  categories?: string[];
  dryRun: boolean;
  continueOnError?: boolean;
}

export interface CategorySyncResult {
  category: string;
  source: string;
  fetched: number;
  valid: number;
  upserted: number;
  usedFallback: boolean;
  error?: string;
  sampleLabels: string[];
}

export interface SyncSummary {
  places: {
    countries: number;
    capitals: number;
    upserted: number;
    skipped?: boolean;
    error?: string;
  };
  movies: {
    count: number;
    upserted: number;
    skipped?: boolean;
  };
  wikidata: CategorySyncResult[];
  dryRun: boolean;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type SleepLike = (ms: number) => Promise<void>;

export interface DatasetWriter {
  upsertPlaces(records: RefPlaceRecord[]): Promise<number>;
  upsertMovies(records: RefMovieRecord[]): Promise<number>;
  upsertWikidata(records: RefWikidataRecord[]): Promise<number>;
}
