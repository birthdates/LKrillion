# LKrillion — Agent Catch-Up & Handoff

**Last Updated:** 2026-11-20
**Project Root:** `/Users/liam/Documents/GitHub/Krillion/KrillionClone`
**Build Status:** `npx tsc --noEmit && npm run build` passes (exit code `0`) across all 25 routes.

---

## 1. Project Overview & Production Scalability Stack
**LKrillion** is a Next.js 15 (App Router) + TypeScript + Tailwind CSS + PostgreSQL 16 + Redis 7 clone of `krillion.io`.

- **Database (PostgreSQL 16):**
  - Service: `postgresql@16` managed via Homebrew LaunchAgent (`sh.brew.postgresql@16.plist`), runs 24/7 and **starts automatically on boot**.
  - Database: `lkrillion` on `postgres://localhost:5432/lkrillion`.
  - Connection Pool: `pg.Pool` (`max: 20`, idle timeout 30s) in `src/lib/db/index.ts` with Drizzle ORM (`drizzle-orm/node-postgres`).
  - Schema: `src/lib/db/schema.ts` (19 tables including `banned_entities`).
- **Cache & Rate Limiting (Redis 7.2.6):**
  - Service: `redis` managed via Homebrew LaunchAgent (`homebrew.mxcl.redis.plist`), runs 24/7 and **starts automatically on boot**.
  - URL: `REDIS_URL="redis://:f83f15690bbf2cc1d5e1254f13b914048aff295f796cd2fc@127.0.0.1:6379"`.
  - Security & Guardrails: `requirepass` enabled, `maxmemory 256mb`, `maxmemory-policy allkeys-lru`.
- **Node / CLI Environment:** Node `v20.17.0` lives at `/usr/local/bin/node`. Prepend `export PATH="/usr/local/bin:/opt/homebrew/bin:/opt/homebrew/opt/postgresql@16/bin:$PATH"` before running commands.

---

## 2. Directory Architecture Refactoring
The code has been cleanly refactored from a flat `src/lib` dump into domain-driven modules. All 15 legacy root shim files have been eliminated, and all routes, components, and scripts import directly from their domain paths:

- `src/lib/db/`: Database pool (`index.ts`) and PostgreSQL schema (`schema.ts`).
- `src/lib/cache/`: Redis client singleton (`redis.ts`) and dual-layer L1 Memory + L2 Redis cache (`cache.ts`).
- `src/lib/security/`: Client IP extractor (`ip.ts`) and Sliding Window rate limiting + 15-minute Auto-Jail (`rate-limit.ts`).
- `src/lib/auth/`: Single-session authentication (`auth.ts`), guest/user player cookies (`player.ts`), and display name validation + AI moderation (`display-name.ts`, `display-name-server.ts`).
- `src/lib/game/`: Core gameplay engine (`dive-engine.ts`), Unlimited pooling (`unlimited-pool.ts`), URL serializer (`result-codec.ts`), answer normalization (`normalize.ts`), and constants (`constants.ts`).
- `src/lib/ai/`: Gemini fallback judge (`gemini-judge.ts`), daily/unlimited batch generator (`gemini-generator.ts`), and Dataset Engine (`dataset-matcher.ts`).
- `src/lib/media/`: Procedural Web Audio SFX (`sfx.ts`) and weather shaders (`weather.ts`).
- `src/lib/cron/`: Daily/weekly dive batch scheduler (`scheduler.ts`).

---

## 3. Security, Rate Limiting & 15-Minute Auto-Jail

### Rate Limiting Tiers
1. **Answer Checks (`/api/check-answer`, `/api/unlimited/check-answer`):**
   - Limit: **15 req / min** per IP + Player.
   - **300ms Sub-Second Guard:** Rejects physically impossible human submissions (`< 300ms` from round start) with a `"Submission too fast"` warning.
2. **Dive Starts (`/api/dive/start`, `/api/unlimited/start`):**
   - Limit: **6 starts / min**.
3. **Display Name AI Moderation (`/api/account/display-name`):**
   - Limit: **5 checks / 10 min** per user (prevents draining Gemini tokens).
4. **Public Reads (`/api/today`, `/api/leaderboards`, `/api/archive`):**
   - Limit: **60 req / min** per IP.

### 15-Minute Auto-Jail
- If any client exceeds **3x the limit** within the sliding window (e.g. 45 rapid answer submissions or 180 rapid page hits):
  - Sets `lkrillion:jail:{identifier}` in Redis for **900 seconds (15 minutes)**.
  - Inserts persistent record into PostgreSQL `banned_entities` table.
  - Returns HTTP 429: `"CRITICAL OVERHEAT: 3X RATE LIMIT EXCEEDED. 15-MINUTE LOCKDOWN ENGAGED."` with `Retry-After: 900`.

### Middleware (`src/middleware.ts`)
- Restricts JSON request bodies to **< 50KB** on all `/api/*` endpoints (prevents payload-stuffing DoS).

---

## 4. Caching & Database Read Reduction

Using a dual-layer cache (`getOrSet(key, ttlSeconds, fetcher)`):
1. **Leaderboards (`/api/leaderboards`):**
   - Heavy table scans, score averages, and streak algorithms are cached in Redis for **60 seconds** (`leaderboards:daily:v1`).
   - Served with HTTP header: `Cache-Control: no-cache, must-revalidate` so browsers never hold stale client caches while the server serves from sub-millisecond Redis.
   - **Instant Event-Driven Invalidation:**
     - Whenever a player finishes a daily dive (`diveSessions.status = "completed"` in `/api/check-answer`), `cacheDel("leaderboards:daily:v1")` is called so their score immediately appears on the board.
     - Whenever any user updates their display name in `/api/account/display-name`, `cacheDel("leaderboards:daily:v1")` is called so the new name appears immediately across all 4 leaderboard tabs.
2. **Display Name 30-Day Cooldown (`display_name_updated_at`):**
   - Users can only set or change their display name **once every 30 days** (enforced on both first setting and subsequent updates).
   - `/api/account/display-name` blocks changes within 30 days with HTTP 429 and returns exact days remaining and next allowed date.
   - `/account` UI shows a locked cooldown banner and countdown when under 30 days.
2. **Today's Active Dive & Prompts (`/api/today`, `getActiveDive()`, `getDivePrompts()`):**
   - Active dive metadata cached for **30 minutes** (`dive:active:today`).
   - 7 round prompts cached for **24 hours** (`dive:prompts:{date}`).
3. **The Catch Reveal Examples (`/api/reveal`, `/api/unlimited/reveal`):**
   - Top 5 examples per rarity tier are deterministic and cached for **24 hours** (`reveal:dive:{date}`, `reveal:unlimited:{runId}`, `reveal:dataset:...`).

---

## 5. Account Lockdown & Guest Boundaries

- **Guests (No Account Required):**
  - Play today's Daily Dive without logging in (`/`, `/api/today`, `/api/dive/start`, `/api/check-answer`).
  - Read-only access to Leaderboards (`/leaderboards`, `/api/leaderboards`).
  - View shared results (`/result?r=...`).
- **Google Account Required (Strictly Enforced):**
  - **Archive Vault (`/archive`, `/api/archive`):** Historical past dives are locked to signed-in users. Signed-out users see the `LOGIN WITH GOOGLE TO PLAY ARCHIVE ⟲` gate card.
  - **Archive Catch Reveals (`/api/reveal`):** Requires Google account.
  - **Leaderboard Submissions:** Only signed-in users with a moderated `displayName` appear on the rankings.
  - **Unlimited Mode (`/unlimited`, `/api/unlimited/*`):** Requires Google account.
  - **Account Management (`/account`, `/api/account/*`):** Requires Google account.

---

## 6. What is `data/dives.json`?
`data/dives.json` was the initial bootstrap seed fixture used to populate the initial 8 days of daily dives and full answer banks into the database via `npm run seed`.
- **Untracked & Ignored:** `data/dives.json` is untracked from Git and added to `.gitignore`. It is kept solely as an offline local backup fixture if needed.
- **Single Source of Truth:** At runtime, the application reads directly from PostgreSQL (and Redis cache), **never** from `dives.json`.
- **Database-Driven Generation:** Both `scripts/generate-daily.ts` and `src/lib/ai/gemini-generator.ts` now query PostgreSQL (`dailyDives`) directly to determine the next dive number and date, and write new dives straight into PostgreSQL tables without modifying `dives.json` on disk.
- **Git Hygiene:** Build artifacts (`tsconfig.tsbuildinfo`, `.DS_Store`, `PLAN.md`) have been untracked, and comprehensive `.gitignore` files are in place at the repo root and within `KrillionClone/`.

---

## 7. Service Verification & Next Steps
Both background services are permanently running and configured to restart at system login/boot:
- `brew services list`:
  ```text
  postgresql@16 started liam ~/Library/LaunchAgents/sh.brew.postgresql@16.plist
  redis         started liam ~/Library/LaunchAgents/homebrew.mxcl.redis.plist
  ```
- Dev Server command:
  ```bash
  export PATH="/usr/local/bin:/opt/homebrew/bin:/opt/homebrew/opt/postgresql@16/bin:$PATH"
  cd /Users/liam/Documents/GitHub/Krillion/KrillionClone && npm run dev
  ```
