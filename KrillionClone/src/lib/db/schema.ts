import {
  sqliteTable,
  text,
  integer,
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
    playerId: text("player_id").notNull(), // userId if logged in, else guest UUID
    date: text("date")
      .notNull()
      .references(() => dailyDives.date, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"), // active | completed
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
  id: text("id").primaryKey(), // UUID
  createdAt: integer("created_at").notNull(),
});

export const unlimitedPrompts = sqliteTable(
  "unlimited_prompts",
  {
    id: text("id").primaryKey(),
    gameId: text("game_id")
      .notNull()
      .references(() => unlimitedGames.id, { onDelete: "cascade" }),
    roundIndex: integer("round_index").notNull(), // 0..6
    text: text("text").notNull(),
    category: text("category"),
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
    status: text("status").notNull().default("active"), // active | completed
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
// 4. SCHEDULER STATE
// ============================================================================
export const schedulerState = sqliteTable("scheduler_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
