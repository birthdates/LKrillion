import {
  pgTable,
  text,
  integer,
  bigint,
  real,
  serial,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// ============================================================================
// 1. USERS & SINGLE-SESSION AUTH
// ============================================================================
export const users = pgTable("users", {
  id: text("id").primaryKey(), // Immutable UUID
  email: text("email").notNull().unique(),
  name: text("name"),
  displayName: text("display_name"),
  displayNameNormalized: text("display_name_normalized").unique(),
  displayNameUpdatedAt: bigint("display_name_updated_at", { mode: "number" }),
  avatarUrl: text("avatar_url"),
  activeCallsign: text("active_callsign"),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const authSessions = pgTable(
  "auth_sessions",
  {
    sessionId: text("session_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)]
);

// ============================================================================
// 2. DAILY DIVES
// ============================================================================
export const dailyDives = pgTable("daily_dives", {
  date: text("date").primaryKey(), // YYYY-MM-DD
  dayNumber: integer("day_number").notNull(),
  resetsAt: text("resets_at").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const prompts = pgTable(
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

export const promptAnswers = pgTable(
  "prompt_answers",
  {
    id: serial("id").primaryKey(),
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

export const diveSessions = pgTable(
  "dive_sessions",
  {
    runId: text("run_id").primaryKey(),
    playerId: text("player_id").notNull(),
    date: text("date")
      .notNull()
      .references(() => dailyDives.date, { onDelete: "cascade" }),
    status: text("status").notNull().default("active"),
    currentRound: integer("current_round").notNull().default(0),
    roundStartedAt: bigint("round_started_at", { mode: "number" }),
    roundExpiresAt: bigint("round_expires_at", { mode: "number" }),
    totalScore: integer("total_score").notNull().default(0),
    completedAt: bigint("completed_at", { mode: "number" }),
  },
  (t) => [
    uniqueIndex("dive_sessions_player_date_idx").on(t.playerId, t.date),
    index("dive_sessions_date_status_score_idx").on(
      t.date,
      t.status,
      t.totalScore,
      t.completedAt
    ),
    index("dive_sessions_status_idx").on(t.status),
  ]
);

export const diveResults = pgTable(
  "dive_results",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => diveSessions.runId, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    roundIndex: integer("round_index").notNull(),
    submittedAnswer: text("submitted_answer").notNull(),
    matchedCanonical: text("matched_canonical"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
    submittedAt: bigint("submitted_at", { mode: "number" }).notNull(),
  },
  (t) => [uniqueIndex("dive_results_run_round_idx").on(t.runId, t.roundIndex)]
);

// ============================================================================
// 3. UNLIMITED POOLED GAMES (MAX 50,000) & 1,000-GAME ROLLING HISTORY
// ============================================================================
export const unlimitedGames = pgTable("unlimited_games", {
  id: text("id").primaryKey(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
});

export const unlimitedPrompts = pgTable(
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

export const unlimitedAnswers = pgTable(
  "unlimited_answers",
  {
    id: serial("id").primaryKey(),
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

export const unlimitedSessions = pgTable(
  "unlimited_sessions",
  {
    runId: text("run_id").primaryKey(),
    playerId: text("player_id").notNull(),
    gameId: text("game_id").notNull(),
    status: text("status").notNull().default("active"),
    currentRound: integer("current_round").notNull().default(0),
    roundStartedAt: bigint("round_started_at", { mode: "number" }),
    roundExpiresAt: bigint("round_expires_at", { mode: "number" }),
    totalScore: integer("total_score").notNull().default(0),
    startedAt: bigint("started_at", { mode: "number" }).notNull(),
    completedAt: bigint("completed_at", { mode: "number" }),
  },
  (t) => [
    index("unlimited_sessions_player_idx").on(t.playerId),
    index("unlimited_sessions_status_game_idx").on(t.status, t.gameId),
  ]
);

export const unlimitedResults = pgTable(
  "unlimited_results",
  {
    id: serial("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => unlimitedSessions.runId, { onDelete: "cascade" }),
    promptId: text("prompt_id").notNull(),
    roundIndex: integer("round_index").notNull(),
    submittedAnswer: text("submitted_answer").notNull(),
    matchedCanonical: text("matched_canonical"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
    submittedAt: bigint("submitted_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("unlimited_results_run_round_idx").on(t.runId, t.roundIndex),
  ]
);

export const userUnlimitedHistory = pgTable(
  "user_unlimited_history",
  {
    id: serial("id").primaryKey(),
    playerId: text("player_id").notNull(),
    gameId: text("game_id")
      .notNull()
      .references(() => unlimitedGames.id, { onDelete: "cascade" }),
    playedAt: bigint("played_at", { mode: "number" }).notNull(),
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
export const refMovies = pgTable(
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

export const refPlaces = pgTable(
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

export const refWikidata = pgTable(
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
export const archivedGames = pgTable(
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
    savedAt: bigint("saved_at", { mode: "number" }).notNull(),
  },
  (t) => [index("archived_games_user_time_idx").on(t.userId, t.savedAt)]
);

// ============================================================================
// 6. SCHEDULER STATE
// ============================================================================
export const schedulerState = pgTable("scheduler_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

// ============================================================================
// 7. SECURITY & BANS (PERSISTENT AUTO-JAIL & ADMINISTRATIVE BANS)
// ============================================================================
export const bannedEntities = pgTable("banned_entities", {
  identifier: text("identifier").primaryKey(), // Client IP or user UUID
  type: text("type").notNull(),               // "ip" | "user"
  reason: text("reason").notNull(),
  bannedAt: bigint("banned_at", { mode: "number" }).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }), // null if permanent
});

// ============================================================================
// 8. DUELS (HEAD-TO-HEAD ASYNCHRONOUS CHALLENGES)
// ============================================================================
export const duels = pgTable(
  "duels",
  {
    id: text("id").primaryKey(), // e.g. duel_c91a82f
    date: text("date").notNull(), // Daily dive date prompts are based on
    challengerId: text("challenger_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    opponentId: text("opponent_id").references(() => users.id, {
      onDelete: "set null",
    }),
    challengerRunId: text("challenger_run_id").notNull(),
    opponentRunId: text("opponent_run_id"),
    challengerScore: integer("challenger_score").notNull(),
    opponentScore: integer("opponent_score"),
    challengerDepth: integer("challenger_depth").notNull(),
    opponentDepth: integer("opponent_depth"),
    status: text("status").notNull().default("pending"), // "pending" | "completed" | "expired"
    winnerId: text("winner_id").references(() => users.id, {
      onDelete: "set null",
    }), // null if tie or pending
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(), // 12h
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    completedAt: bigint("completed_at", { mode: "number" }),
  },
  (t) => [
    index("duels_challenger_idx").on(t.challengerId),
    index("duels_opponent_idx").on(t.opponentId),
    index("duels_challenger_created_idx").on(t.challengerId, t.createdAt),
    index("duels_opponent_created_idx").on(t.opponentId, t.createdAt),
    index("duels_status_created_idx").on(t.status, t.createdAt),
    index("duels_winner_idx").on(t.winnerId, t.completedAt),
  ]
);

export const duelRoundSnapshots = pgTable(
  "duel_round_snapshots",
  {
    id: serial("id").primaryKey(),
    duelId: text("duel_id")
      .notNull()
      .references(() => duels.id, { onDelete: "cascade" }),
    playerId: text("player_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roundIndex: integer("round_index").notNull(), // 0..6
    promptId: text("prompt_id").notNull(),
    submittedAnswer: text("submitted_answer").notNull(),
    matchedCanonical: text("matched_canonical"),
    tier: text("tier").notNull(),
    score: integer("score").notNull(),
    depthMeters: integer("depth_meters").notNull(),
    submittedAt: bigint("submitted_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("duel_snapshots_duel_player_idx").on(t.duelId, t.playerId, t.roundIndex),
  ]
);

// ============================================================================
// 9. IN-APP NOTIFICATIONS
// ============================================================================
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // "duel_completed" | "duel_expired" | "duel_challenge"
    title: text("title").notNull(),
    body: text("body").notNull(),
    linkUrl: text("link_url"),
    readAt: bigint("read_at", { mode: "number" }),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("notifications_user_exp_idx").on(t.userId, t.expiresAt),
    index("notifications_user_read_idx").on(t.userId, t.readAt),
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
  ]
);

// ============================================================================
// 10. DIVER CALLSIGNS
// ============================================================================
export const userCallsigns = pgTable(
  "user_callsigns",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    callsignKey: text("callsign_key").notNull(),
    unlockedAt: bigint("unlocked_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("user_callsigns_user_key_idx").on(t.userId, t.callsignKey),
    index("user_callsigns_user_idx").on(t.userId),
  ]
);

// ============================================================================
// 11. UNLIMITED BOUNTY BOARD
// ============================================================================
export const dailyBounties = pgTable(
  "daily_bounties",
  {
    id: text("id").primaryKey(), // e.g. "bounty_2026-11-22_0"
    date: text("date").notNull(), // YYYY-MM-DD in America/New_York
    bountyIndex: integer("bounty_index").notNull(), // 0, 1, 2
    templateKey: text("template_key").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    targetValue: integer("target_value").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [uniqueIndex("daily_bounties_date_index_idx").on(t.date, t.bountyIndex)]
);

export const userBountyProgress = pgTable(
  "user_bounty_progress",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bountyId: text("bounty_id")
      .notNull()
      .references(() => dailyBounties.id, { onDelete: "cascade" }),
    date: text("date").notNull(), // YYYY-MM-DD in America/New_York
    currentValue: integer("current_value").notNull().default(0),
    isCompleted: integer("is_completed").notNull().default(0), // 0 or 1
    completedAt: bigint("completed_at", { mode: "number" }),
    isRerolled: integer("is_rerolled").notNull().default(0),
    overrideTemplateKey: text("override_template_key"),
  },
  (t) => [
    uniqueIndex("user_bounty_user_bounty_idx").on(t.userId, t.bountyId),
    index("user_bounty_user_date_idx").on(t.userId, t.date),
  ]
);

// ============================================================================
// 12. PRIVATE CREWS (FLOTILLAS)
// ============================================================================
export const crews = pgTable(
  "crews",
  {
    id: text("id").primaryKey(), // e.g. "crew_9f82ab"
    name: text("name").notNull(), // 3-20 chars
    nameNormalized: text("name_normalized").notNull().unique(),
    inviteCode: text("invite_code").notNull().unique(), // 6 uppercase alphanumeric chars (e.g. "ABYSS7")
    captainId: text("captain_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("crews_invite_code_idx").on(t.inviteCode),
    index("crews_captain_idx").on(t.captainId),
  ]
);

export const crewMembers = pgTable(
  "crew_members",
  {
    id: serial("id").primaryKey(),
    crewId: text("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("diver"), // "captain" | "diver"
    joinedAt: bigint("joined_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("crew_members_user_idx").on(t.userId), // Strictly 1 active crew per diver
    index("crew_members_crew_idx").on(t.crewId),
  ]
);

export const crewWeeklyDepth = pgTable(
  "crew_weekly_depth",
  {
    id: serial("id").primaryKey(),
    crewId: text("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    weekKey: text("week_key").notNull(), // e.g. "2026-W47" based on America/New_York
    depthMeters: integer("depth_meters").notNull().default(0),
    notifiedTier: integer("notified_tier").notNull().default(0), // Highest tier (1..4) already notified
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("crew_weekly_depth_crew_week_idx").on(t.crewId, t.weekKey),
    index("crew_weekly_depth_week_idx").on(t.weekKey),
  ]
);

// ============================================================================
// INFERRED SELECT & INSERT TYPES
// ============================================================================
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type AuthSession = typeof authSessions.$inferSelect;
export type NewAuthSession = typeof authSessions.$inferInsert;
export type DailyDive = typeof dailyDives.$inferSelect;
export type NewDailyDive = typeof dailyDives.$inferInsert;
export type Prompt = typeof prompts.$inferSelect;
export type NewPrompt = typeof prompts.$inferInsert;
export type PromptAnswer = typeof promptAnswers.$inferSelect;
export type NewPromptAnswer = typeof promptAnswers.$inferInsert;
export type DiveSession = typeof diveSessions.$inferSelect;
export type NewDiveSession = typeof diveSessions.$inferInsert;
export type DiveResult = typeof diveResults.$inferSelect;
export type NewDiveResult = typeof diveResults.$inferInsert;
export type UnlimitedGame = typeof unlimitedGames.$inferSelect;
export type NewUnlimitedGame = typeof unlimitedGames.$inferInsert;
export type UnlimitedPrompt = typeof unlimitedPrompts.$inferSelect;
export type NewUnlimitedPrompt = typeof unlimitedPrompts.$inferInsert;
export type UnlimitedAnswer = typeof unlimitedAnswers.$inferSelect;
export type NewUnlimitedAnswer = typeof unlimitedAnswers.$inferInsert;
export type UnlimitedSession = typeof unlimitedSessions.$inferSelect;
export type NewUnlimitedSession = typeof unlimitedSessions.$inferInsert;
export type UnlimitedResult = typeof unlimitedResults.$inferSelect;
export type NewUnlimitedResult = typeof unlimitedResults.$inferInsert;
export type UserUnlimitedHistory = typeof userUnlimitedHistory.$inferSelect;
export type NewUserUnlimitedHistory = typeof userUnlimitedHistory.$inferInsert;
export type RefMovie = typeof refMovies.$inferSelect;
export type NewRefMovie = typeof refMovies.$inferInsert;
export type RefPlace = typeof refPlaces.$inferSelect;
export type NewRefPlace = typeof refPlaces.$inferInsert;
export type RefWikidata = typeof refWikidata.$inferSelect;
export type NewRefWikidata = typeof refWikidata.$inferInsert;
export type ArchivedGame = typeof archivedGames.$inferSelect;
export type NewArchivedGame = typeof archivedGames.$inferInsert;
export type SchedulerState = typeof schedulerState.$inferSelect;
export type NewSchedulerState = typeof schedulerState.$inferInsert;
export type BannedEntity = typeof bannedEntities.$inferSelect;
export type NewBannedEntity = typeof bannedEntities.$inferInsert;
export type Duel = typeof duels.$inferSelect;
export type NewDuel = typeof duels.$inferInsert;
export type DuelRoundSnapshot = typeof duelRoundSnapshots.$inferSelect;
export type NewDuelRoundSnapshot = typeof duelRoundSnapshots.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type UserCallsign = typeof userCallsigns.$inferSelect;
export type NewUserCallsign = typeof userCallsigns.$inferInsert;
export type DailyBounty = typeof dailyBounties.$inferSelect;
export type NewDailyBounty = typeof dailyBounties.$inferInsert;
export type UserBountyProgress = typeof userBountyProgress.$inferSelect;
export type NewUserBountyProgress = typeof userBountyProgress.$inferInsert;
export type Crew = typeof crews.$inferSelect;
export type NewCrew = typeof crews.$inferInsert;
export type CrewMember = typeof crewMembers.$inferSelect;
export type NewCrewMember = typeof crewMembers.$inferInsert;
export type CrewWeeklyDepth = typeof crewWeeklyDepth.$inferSelect;
export type NewCrewWeeklyDepth = typeof crewWeeklyDepth.$inferInsert;
