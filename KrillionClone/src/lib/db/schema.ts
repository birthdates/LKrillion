import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

// ============================================================================
// 1. USERS & SINGLE-SESSION AUTH
// ============================================================================
export const users = sqliteTable("users", {
  id: text("id").primaryKey(), // Immutable UUID
  email: text("email").notNull().unique(),
  name: text("name"),
  avatarUrl: text("avatar_url"),
  createdAt: integer("created_at").notNull(),
});

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    sessionId: text("session_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)]
);

// ============================================================================
// 2. DAILY DIVES
// ============================================================================
export const dailyDives = sqliteTable("daily_dives", {
  date: text("date").primaryKey(), // YYYY-MM-DD
  dayNumber: integer("day_number").notNull(),
  resetsAt: text("resets_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const prompts = sqliteTable(
  "prompts",
  {
    id: text("id").primaryKey(), // e.g. "2026-11-20:p1"
    date: text("date")
      .notNull()
      .references(() => dailyDives.date, { onDelete: "cascade" }),
    roundIndex: integer("round_index").notNull(), // 0..6
    text: text("text").notNull(),
    category: text("category"),
    templateKey: text("template_key"),
    paramsJson: text("params_json"),
  },
  (t) => [uniqueIndex("prompts_date_round_idx").on(t.date, t.roundIndex)]
);

export const promptAnswers = sqliteTable(
  "prompt_answers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => prompts.id, { onDelete: "cascade" }),
    canonical: text("canonical").notNull(),
    normalized: text("normalized").notNull(),
    aliasesJson: text("aliases_json").notNull().default("[]"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
  },
  (t) => [
    index("prompt_answers_prompt_idx").on(t.promptId),
    index("prompt_answers_norm_idx").on(t.promptId, t.normalized),
  ]
);

export const diveSessions = sqliteTable(
  "dive_sessions",
  {
    runId: text("run_id").primaryKey(),
    playerId: text("player_id").notNull(),
    date: text("date")
      .notNull()
      .references(() => dailyDives.date, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"),
    currentRound: integer("current_round").notNull().default(0),
    roundStartedAt: integer("round_started_at"),
    roundExpiresAt: integer("round_expires_at"),
    totalScore: integer("total_score").notNull().default(0),
    completedAt: integer("completed_at"),
  },
  (t) => [uniqueIndex("dive_sessions_player_date_idx").on(t.playerId, t.date)]
);

export const diveResults = sqliteTable(
  "dive_results",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => diveSessions.runId, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    roundIndex: integer("round_index").notNull(),
    submittedAnswer: text("submitted_answer").notNull(),
    matchedCanonical: text("matched_canonical"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
    submittedAt: integer("submitted_at").notNull(),
  },
  (t) => [uniqueIndex("dive_results_run_round_idx").on(t.runId, t.roundIndex)]
);

// ============================================================================
// 3. UNLIMITED POOLED GAMES (MAX 50,000) & 1,000-GAME ROLLING HISTORY
// ============================================================================
export const unlimitedGames = sqliteTable("unlimited_games", {
  id: text("id").primaryKey(),
  createdAt: integer("created_at").notNull(),
});

export const unlimitedPrompts = sqliteTable(
  "unlimited_prompts",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => unlimitedGames.id, { onDelete: "cascade" }),
    roundIndex: integer("round_index").notNull(),
    text: text("text").notNull(),
    category: text("category"),
    templateKey: text("template_key"),
    paramsJson: text("params_json"),
  },
  (t) => [
    uniqueIndex("unlimited_prompts_game_round_idx").on(t.gameId, t.roundIndex),
  ]
);

export const unlimitedAnswers = sqliteTable(
  "unlimited_answers",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    promptId: text("prompt_id")
      .notNull()
      .references(() => unlimitedPrompts.id, { onDelete: "cascade" }),
    canonical: text("canonical").notNull(),
    normalized: text("normalized").notNull(),
    aliasesJson: text("aliases_json").notNull().default("[]"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
  },
  (t) => [
    index("unlimited_answers_prompt_idx").on(t.promptId),
    index("unlimited_answers_norm_idx").on(t.promptId, t.normalized),
  ]
);

export const unlimitedSessions = sqliteTable(
  "unlimited_sessions",
  {
    runId: text("run_id").primaryKey(),
    playerId: text("player_id").notNull(),
    gameId: text("game_id")
      .notNull()
      .references(() => unlimitedGames.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"),
    currentRound: integer("current_round").notNull().default(0),
    roundStartedAt: integer("round_started_at"),
    roundExpiresAt: integer("round_expires_at"),
    totalScore: integer("total_score").notNull().default(0),
    startedAt: integer("started_at").notNull(),
    completedAt: integer("completed_at"),
  },
  (t) => [index("unlimited_sessions_player_idx").on(t.playerId)]
);

export const unlimitedResults = sqliteTable(
  "unlimited_results",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: text("run_id")
      .notNull()
      .references(() => unlimitedSessions.runId, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    roundIndex: integer("round_index").notNull(),
    submittedAnswer: text("submitted_answer").notNull(),
    matchedCanonical: text("matched_canonical"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
    submittedAt: integer("submitted_at").notNull(),
  },
  (t) => [
    uniqueIndex("unlimited_results_run_round_idx").on(t.runId, t.roundIndex),
  ]
);

export const userUnlimitedHistory = sqliteTable(
  "user_unlimited_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    playerId: text("player_id").notNull(),
    gameId: text("game_id")
      .notNull()
      .references(() => unlimitedGames.id, { onDelete: "cascade" }),
    playedAt: integer("played_at").notNull(),
  },
  (t) => [
    uniqueIndex("user_unlimited_history_player_game_idx").on(
      t.playerId,
      t.gameId
    ),
    index("user_unlimited_history_player_time_idx").on(
      t.playerId,
      t.playedAt
    ),
  ]
);

// ============================================================================
// 4. REFERENCE DATASETS (ZERO-COPY DATASET ENGINE)
// ============================================================================
export const refMovies = sqliteTable(
  "ref_movies",
  {
    tconst: text("tconst").primaryKey(),
    title: text("title").notNull(),
    normalized: text("normalized").notNull(),
    titleType: text("title_type").notNull(), // movie | tvSeries
    startYear: integer("start_year"),
    genres: text("genres").notNull().default(""),
    numVotes: integer("num_votes").notNull(),
    averageRating: real("average_rating").notNull().default(0),
  },
  (t) => [
    index("ref_movies_norm_idx").on(t.normalized),
    index("ref_movies_year_votes_idx").on(t.startYear, t.numVotes),
  ]
);

export const refPlaces = sqliteTable(
  "ref_places",
  {
    id: text("id").primaryKey(), // e.g. "country:PT", "capital:PT:lisbon"
    kind: text("kind").notNull(), // country | capital | city
    name: text("name").notNull(),
    normalized: text("normalized").notNull(),
    aliasesJson: text("aliases_json").notNull().default("[]"),
    region: text("region").notNull().default(""),
    population: integer("population").notNull().default(0),
  },
  (t) => [
    index("ref_places_kind_norm_idx").on(t.kind, t.normalized),
    index("ref_places_pop_idx").on(t.kind, t.population),
  ]
);

export const refWikidata = sqliteTable(
  "ref_wikidata",
  {
    id: text("id").primaryKey(), // e.g. "dog_breed:Q38518"
    category: text("category").notNull(), // dog_breed | chemical_element | instrument | anime
    label: text("label").notNull(),
    normalized: text("normalized").notNull(),
    aliasesJson: text("aliases_json").notNull().default("[]"),
    sitelinks: integer("sitelinks").notNull().default(0),
  },
  (t) => [
    index("ref_wikidata_cat_norm_idx").on(t.category, t.normalized),
    index("ref_wikidata_sitelinks_idx").on(t.category, t.sitelinks),
  ]
);

// ============================================================================
// 5. ACCOUNT SAVED ARCHIVE (MAX 100 GAMES FIFO PER USER)
// ============================================================================
export const archivedGames = sqliteTable(
  "archived_games",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(), // "daily" | "unlimited"
    titleLabel: text("title_label").notNull(),
    diveDate: text("dive_date"),
    totalScore: integer("total_score").notNull(),
    payloadJson: text("payload_json").notNull(),
    savedAt: integer("saved_at").notNull(),
  },
  (t) => [index("archived_games_user_time_idx").on(t.userId, t.savedAt)]
);

// ============================================================================
// 6. SCHEDULER STATE
// ============================================================================
export const schedulerState = sqliteTable("scheduler_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
