# Krillion Workspace

Welcome to the **Krillion** repository. This project contains a complete, production-grade recreation of the ocean-depth trivia game [*Krillion*](https://krillion.io) alongside an automated AI-powered Tampermonkey bot solver.

```
Krillion/
├── KrillionScript/          # Tampermonkey AI Diver bot solver (Gemini-powered)
│   └── krillion-ai-diver.user.js
└── KrillionClone/           # Full-stack Next.js 15 clone of the Krillion web app
    ├── src/
    │   ├── app/             # Next.js App Router (pages & API routes)
    │   ├── components/      # UI components & HTML5 Canvas ocean renderer
    │   └── lib/             # Modular domain libraries (ai, auth, cache, cron, db, etc.)
    ├── scripts/             # Database seeding, daily prompt generation, and datasets
    ├── public/              # Static assets (pixel art sprites, fonts, textures)
    └── drizzle/             # Drizzle ORM schema migrations
```

---

## Table of Contents

- [Part 1: KrillionScript (AI Diver Bot)](#part-1-krillionscript-ai-diver-bot)
  - [Overview](#overview)
  - [Features](#features)
  - [Installation & Browser Setup](#installation--browser-setup)
  - [Configurable Options & Settings](#configurable-options--settings)
  - [How the Solver Works](#how-the-solver-works)
  - [Ghost Mode & Stealth](#ghost-mode--stealth)
- [Part 2: KrillionClone (The Web Application)](#part-2-krillionclone-the-web-application)
  - [Overview & Architecture](#overview--architecture)
  - [Tech Stack](#tech-stack)
  - [System Requirements](#system-requirements)
  - [Directory Structure](#directory-structure)
  - [Environment Variables (.env.local)](#environment-variables-envlocal)
  - [Step-by-Step Setup & Run Guide](#step-by-step-setup--run-guide)
  - [Database Operations & Seeding](#database-operations--seeding)
  - [Game Modes & Scoring Mechanics](#game-modes--scoring-mechanics)
  - [Visual & Audio Engine](#visual--audio-engine)
  - [Security, Rate-Limiting & Jailing](#security-rate-limiting--jailing)
  - [API Reference](#api-reference)

---

# Part 1: KrillionScript (AI Diver Bot)

Located in [`KrillionScript/krillion-ai-diver.user.js`](./KrillionScript/krillion-ai-diver.user.js), **Krillion AI Diver** is a lightweight, high-performance userscript designed to run via **Tampermonkey** or **Violentmonkey**. It injects a draggable, retro CRT cyber-themed HUD directly into both the official `krillion.io` site and the local `KrillionClone` instance, acting as an automated, human-like bot solver.

### Overview

- **Target Sites:** Automatically matches `https://krillion.io/*`, `https://*.krillion.io/*`, `https://lkrillion.io/*`, `https://*.lkrillion.io/*`, `http://localhost:*/*`, and `http://127.0.0.1:*/*`.
- **Automatic Site Detection (Non-IP/Domain):** Intelligently detects whether you are playing on the clone website (**LKrillion**) or the official site (**Krillion**) using DOM signatures, document title, and storage signatures without relying on IP or hostname checks. Displays the active environment directly in the cyber HUD status panel and header badge.
- **Underlying Engine:** Powered by the **Google Gemini API** (`generativelanguage.googleapis.com`) with automated model fallback chains.
- **Human Emulation:** Uses randomized typing speeds (WPM), inter-keystroke jitter, and customizable thinking delays to bypass bot-detection heuristics and feel indistinguishable from human play.

### Features

1. **Draggable Left Rail HUD:**
   - Injects a CRT scanline HUD directly into the page DOM (`#krillion-ai-hud`).
   - Styled with custom cybernetic blue-cyan gradients (`#38bdf8`), drop glows, and monospace fonts (`JetBrains Mono` and `Silkscreen`).
   - Collapsible header to save screen space during dives.
2. **Ghost Mode (Stealth):**
   - Completely hides the HUD and suppresses UI traces from DOM observation.
   - Default hotkey: <kbd>Home</kbd> (can be rebound to any key directly in the HUD).
3. **Humanized Typing & Delay Simulation:**
   - **Thinking Time Range:** Configurable `Min` and `Max` delays (e.g. 3s to 12s) before answering.
   - **WPM Simulation:** Configurable typing speed range (e.g. 60 to 110 WPM) with natural timing variance per letter.
4. **Target Score Band Selector:**
   - Allows you to deliberately target a specific rarity band rather than always answering the top pick:
     - **Plankton (10 pts):** Most common, first-thought answers.
     - **Too Clever (15 pts):** Cliché "obscure" trap picks that most players guess.
     - **Schooler (30 pts):** Solid mid-tier common answers.
     - **Rare (60 pts):** Genuinely uncommon answers.
     - **Deep Cut (85 pts):** Obscure, deeply hidden answers.
     - **One in a Krillion (100 pts):** Ultra-rare, top-tier trench gems.
5. **Multi-Model Fallback Strategy:**
   - Automatically chains across available Gemini preview and flash-lite models if rate limits or quota errors are encountered:
     - `gemini-3.1-flash-lite-preview`
     - `gemini-3.5-flash-lite`
     - `gemini-3.6-flash`
     - `gemini-3.8-flash`
     - `gemini-4-hydrogen`
     - `gemini-4-neon`
     - `gemini-2.5-flash-lite`
6. **Smart DOM Observers:**
   - Watches for round transitions, countdown timers, and answer inputs without manual user intervention.
   - Automatically focuses inputs, types out characters sequentially, and triggers the `DIVE` descent button.
7. **LKrillion Clone & Unlimited Mode Compatibility:**
   - Seamlessly supports `h1` prompt extraction alongside category badges without misidentifying category names as questions.
   - Fully supports both `DESCEND ▼` and final round `SURFACE ▲` buttons.
   - Reads both standard Daily Dive and Unlimited combined `DEPTH / SCORE` top bars with negative depth offsets (`-1,000m`).
   - Detects dive completion across Daily, Unlimited, and Archive modes.

### Installation & Browser Setup

1. Install the [Tampermonkey extension](https://www.tampermonkey.net/) in Chrome, Brave, Firefox, or Edge.
2. Open the Tampermonkey Dashboard, click the **Utilities** or **+ (Add Script)** tab.
3. Copy the entire contents of [`KrillionScript/krillion-ai-diver.user.js`](./KrillionScript/krillion-ai-diver.user.js) and paste it into the editor.
4. Save the script (<kbd>Ctrl+S</kbd> or <kbd>Cmd+S</kbd>).
5. Navigate to either `https://krillion.io` or your local instance at `http://localhost:3000`.
6. The cyber HUD will appear in the top-left area. Paste your free **Google Gemini API Key** (obtainable from [Google AI Studio](https://aistudio.google.com/apikey)) into the API Key field and save.

### Configurable Options & Settings

All settings are stored in Tampermonkey's isolated persistent storage (`GM_setValue`):

| Setting | Default | Range | Description |
| :--- | :--- | :--- | :--- |
| **Enabled** | `true` | On / Off | Master switch to pause or resume automated answering |
| **Gemini API Key** | `""` | Valid Key | Your Google AI Studio API key |
| **Thinking Time** | `3s – 12s` | `1s – 25s` | Randomized pause before starting to type |
| **Typing Speed** | `60 – 105` | `20 – 200 WPM` | Simulated typing velocity with inter-key variations |
| **Target Score** | `60 – 100` | `10 – 100 pts` | Desired point tier to aim for during each round |
| **Thinking Level** | `Medium` | Low / Med / High | Gemini model reasoning effort depth |
| **Ghost Keybind** | <kbd>Home</kbd> | Any Key | Global keyboard shortcut to toggle HUD visibility |

---

# Part 2: KrillionClone (The Web Application)

Located in [`KrillionClone/`](./KrillionClone/), this is a full-featured, zero-compromise clone of **Krillion**. Built with Next.js 15 (App Router, Turbopack) and React 19, it includes real-time Canvas graphics, procedural Web Audio synthesis, PostgreSQL 16 persistence, Redis 7 caching and rate limiting, Google OAuth authentication, and automated midnight EST daily dive generation.

---

### Tech Stack

- **Framework:** [Next.js 15.1.6](https://nextjs.org/) (App Router, Turbopack, React 19 Server & Client Components)
- **Language:** TypeScript 5.7 (strict typing, no `any` shims)
- **Styling:** Tailwind CSS 3.4 with custom retro CRT dark-mode palette (`#050a14` abyss, `#4de3ff` cyan, `#ff5d8f` pink, `#ffd166` gold)
- **Database:** [PostgreSQL 16](https://www.postgresql.org/) with [Drizzle ORM 0.38](https://orm.drizzle.team/)
- **Cache & Rate Limiter:** [Redis 7](https://redis.io/) (`ioredis`) for sliding-window rate limiting, 15-minute auto-jails, and sub-millisecond leaderboard caching
- **Authentication:** Google OAuth 2.0 with cryptographically signed HMAC player cookies
- **AI Generator & Evaluator:** Google Gemini API (`@google/genai` / REST) for automated midnight dive creation and answer matching
- **Graphics:** HTML5 Canvas 2D engine running at 60 FPS with pixel-art trench biomes, dynamic weather, and particle physics
- **Audio:** 100% procedural Web Audio API synthesizer (no external audio files)

---

### System Requirements

- **Node.js:** `v20.12.0` or higher (tested on Node v20 & v22)
- **Package Manager:** `npm` (v10+)
- **PostgreSQL:** `v16+` (listening on `localhost:5432`)
- **Redis:** `v7.0+` (listening on `127.0.0.1:6379`)
- **Operating System:** macOS (Apple Silicon / Intel), Linux (Ubuntu 22.04+), or Windows WSL2

---

### Directory Structure

The codebase is organized into cleanly partitioned domain modules inside `KrillionClone/src/`:

```
KrillionClone/
├── drizzle/                    # Drizzle ORM schema migrations
├── prompts/                    # Gemini web prompt templates (e.g., manual pack generator)
├── public/                     # Static media
│   ├── tiers/                  # Pixel art creature sprites (krillion-gold, deepcut, rare, schooler, fossil)
│   ├── fonts/                  # Custom VT323 pixel font
│   └── gen/                    # Pre-rendered cards & ocean textures
├── scripts/                    # CLI operational scripts
│   ├── seed.ts                 # Database seed script (daily dive, prompts, answers)
│   ├── generate-daily.ts       # Gemini-powered automated dive generator
│   ├── regen-daily-questions.ts # Two-phase expansive dive regenerator
│   └── sync-datasets.ts        # Canonical trivia corpus sync
└── src/
    ├── app/                    # Next.js App Router
    │   ├── account/            # Player profile & 30-day display name manager
    │   ├── archive/            # Historical calendar dive picker
    │   ├── leaderboards/       # Cached global & daily rankings
    │   ├── packs/              # Trivia category pack selector
    │   ├── result/             # Shareable result card & breakdown
    │   ├── unlimited/          # Infinite procedural unranked dive mode
    │   ├── page.tsx            # The Daily Dive main page
    │   └── api/                # REST endpoints
    │       ├── account/        # Profile & display name cooldown APIs
    │       ├── archive/        # Past dive data loader
    │       ├── auth/           # Google OAuth handlers
    │       ├── check-answer/   # Answer validation & scoring
    │       ├── dive/start/     # Daily dive session initialization
    │       ├── leaderboards/   # Cached leaderboard query
    │       ├── next-dive/      # 12:00 AM EST countdown timer
    │       ├── reveal/         # Tier answer reveals & gem unlocks
    │       ├── today/          # Today's active dive loader
    │       └── unlimited/      # Unlimited session, answer, & reveal endpoints
    ├── components/             # Reusable React components
    │   ├── KrillionGame.tsx    # Daily Dive interactive game loop & UI
    │   ├── OceanCanvas.tsx     # 60fps HTML5 Canvas 2D engine
    │   ├── PixelGoogleIcon.tsx # Sharp 16x16 pixel SVG Google logo
    │   ├── ResultsLog.tsx      # Dive complete summary, bell curve, & dive log
    │   └── SettingsModal.tsx   # Audio, colorblind, and account settings
    └── lib/                    # Domain logic
        ├── ai/                 # Gemini API prompt generation & answer evaluator
        ├── auth/               # Google OAuth, cookie signing, & session management
        ├── cache/              # Redis connection & leaderboard cache
        ├── cron/               # Exact midnight 12:00 AM EST scheduler
        ├── db/                 # PostgreSQL connection pool & Drizzle schemas
        ├── game/               # Scoring formulas, tier definitions, & game constants
        ├── media/              # Procedural Web Audio synth & weather simulation
        └── security/           # Rate limiting & 15-minute IP jailing
```

---

### Environment Variables (`.env.local`)

Create a `.env.local` file inside `KrillionClone/`. You can copy from `.env.example`:

```bash
cd KrillionClone
cp .env.example .env.local
```

Here is a breakdown of every required variable:

```env
# ==============================================================================
# 1. GOOGLE GEMINI AI
# ==============================================================================
# Free-tier key from https://aistudio.google.com/apikey
# Used by scripts/generate-daily.ts and real-time answer evaluations
GEMINI_API_KEY="AIzaSyYourGeminiApiKeyHere..."

# ==============================================================================
# 2. SESSION & COOKIE SECURITY
# ==============================================================================
# Secret used for HMAC-SHA256 signing of player cookies.
# Generate a strong 64-character secret with: openssl rand -hex 32
PLAYER_COOKIE_SECRET="7f3c4d5e6a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d"

# ==============================================================================
# 3. GOOGLE OAUTH 2.0 (AUTHENTICATION)
# ==============================================================================
# Created at: https://console.cloud.google.com/apis/credentials
# Ensure you add the Authorized Redirect URI:
# http://localhost:3000/api/auth/google/callback (for local dev)
# https://yourdomain.com/api/auth/google/callback (for production)
GOOGLE_CLIENT_ID="your-app-id.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="GOCSPX-yourClientSecret"
NEXT_PUBLIC_APP_URL="http://localhost:3000"

# ==============================================================================
# 4. POSTGRESQL 16 DATABASE
# ==============================================================================
# Full connection string to PostgreSQL 16
# Format: postgres://<user>:<password>@<host>:<port>/<dbname>
DATABASE_URL="postgres://localhost:5432/lkrillion"

# ==============================================================================
# 5. REDIS 7 CACHE & RATE LIMITING
# ==============================================================================
# Connection URI for Redis 7. Supports password-protected instances.
# Format: redis://:<password>@<host>:<port>
REDIS_URL="redis://:your-redis-password@127.0.0.1:6379"
```

---

### Step-by-Step Setup & Run Guide

#### 1. Start Prerequisites (PostgreSQL 16 & Redis 7)

On macOS via Homebrew:
```bash
# Start PostgreSQL 16
brew services start postgresql@16

# Start Redis 7
brew services start redis
```

Verify services are running:
```bash
brew services list
```

Create the PostgreSQL database (if not already created):
```bash
createdb lkrillion
```

#### 2. Install Dependencies

```bash
cd KrillionClone
npm install
```

#### 3. Push Database Schema & Run Seeds

Push the Drizzle ORM schema to PostgreSQL:
```bash
npm run db:push
```

Seed the database with the inaugural daily dive (Dive #128), prompts, answers, and sample leaderboards:
```bash
npm run seed
```

*(Optional)* Launch Drizzle Studio to inspect database records in your browser:
```bash
npm run db:studio
```

#### 4. Run the Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

#### 5. Build for Production

```bash
npm run build
npm start
```

---

### Database Operations & Seeding

The application includes dedicated maintenance scripts in `KrillionClone/scripts/`:

| Command | Script | Description |
| :--- | :--- | :--- |
| `npm run db:push` | `drizzle-kit push` | Applies schema updates in `src/lib/db/schema.ts` directly to PostgreSQL |
| `npm run seed` | `scripts/seed.ts` | Populates dives, categories, trivia prompts, and tier answer dictionaries from `data/dives.json` |
| `npm run generate` | `scripts/generate-daily.ts` | Calls Gemini API to generate 7 novel prompts and pre-ranked answer bands |
| `npm run regen-daily-questions` | `scripts/regen-daily-questions.ts` | Regenerates today's daily dive with two-phase expansive validation |
| `npm run sync-datasets` | `scripts/sync-datasets.ts` | Refreshes offline canonical dictionaries for instant local fuzzy matching |

#### Manual Pack Generation (`prompts/gemini-pack-generator.md`)

If you want to generate daily trivia packs without using automated Gemini API calls (e.g., using a Gemini web/mobile subscription directly):
1. Copy the prompt template from [`KrillionClone/prompts/gemini-pack-generator.md`](file:///Users/liam/Documents/GitHub/Krillion/KrillionClone/prompts/gemini-pack-generator.md).
2. Paste it into the Gemini web or mobile app.
3. Save the resulting JSON payload to `KrillionClone/data/dives.json`.
4. Run `npm run seed` to load the generated dive packs and tiered answers into the database.

---

### Game Modes & Scoring Mechanics

#### 1. The Daily Dive (`/`)
- **7 Prompts per Day:** Resetting strictly at **12:00 AM EST** (05:00 UTC).
- **Time Limits:** 3-second descent countdown followed by 30 seconds per prompt.
- **Single Attempt:** Scores are locked upon completion and automatically posted to the daily leaderboard.
- **Top Countdown Banner:** Once finished, the main view switches to your completed dive summary with a live ticking countdown: `NEXT DIVE IN HH:MM:SS`.

#### 2. Unlimited Dive (`/unlimited`)
- **Endless Diving:** Play continuous procedurally generated dives without waiting for the daily reset.
- **Unranked Sandbox:** Ideal for practicing obscurity pulls and testing trivia knowledge.

#### 3. Archive Mode (`/archive`)
- **Historical Calendar:** Dive into past daily challenges and compare your scores with historical player distributions.

#### 4. The 6-Tier Scoring Model
Each prompt calculates answer depth based on relative obscurity:

| Tier | Points | Meters | Creature | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Plankton** | `10 pts` | `-100m` | Plankton | The obvious answer everyone blurts out first |
| **Too Clever** | `15 pts` | `-150m` | Clown Krill | The classic decoy — famously "obscure" trap pick |
| **Schooler** | `30 pts` | `-300m` | Schooler Fish | Solid, mid-tier answer that swims with the school |
| **Rare** | `60 pts` | `-600m` | Rare Squid | Genuinely uncommon pull below the thermocline |
| **Deep Cut** | `85 pts` | `-850m` | Angler Fish | True obscurity — few divers go this deep |
| **One in a LKrillion** | `100 pts` | `-1,000m` | Golden Krill | Designated trench floor gem (max score: 700 pts) |

---

### Visual & Audio Engine

#### 1. Canvas 2D Retro Ocean Engine ([`OceanCanvas.tsx`](./KrillionClone/src/components/OceanCanvas.tsx))
- **Performance:** Hardware-accelerated 60 FPS rendering with device pixel ratio scaling (`dpr`).
- **Depth Biomes:** Procedural trench walls fade in below 380m:
  - *Epipelagic Zone* (0m – 200m)
  - *Mesopelagic Twilight* (200m – 1,000m)
  - *Bathypelagic Midnight* (1,000m – 2,500m)
  - *Abyssopelagic Trench* (2,500m – 4,000m)
  - *Hadal Floor* (4,000m – 7,000m+)
- **Dynamic Daily Weather:** Synchronized with the player's local date:
  - Clear skies with twinkling stars & shooting meteors
  - Fog layers drifting across the water surface
  - Rain with pixel water splashes
  - Severe storms with procedural lightning bolts and sky flashes
  - Snow drift with gentle accumulation
  - Bioluminescent phytoplankton pulsing at wave crests

#### 2. One in a LKrillion Swarm & Golden Krill Transformation
- **Krillion Swarm Descent:** When scoring a 100-point answer, the descending answer banner (`"ANSWER" ▼`) is surrounded by a school of 15 swimming pink krillions (including a 34px school leader) that wiggle, bob, and descend with the banner alongside rising bubble streams.
- **Golden Krill Evolution:** Scoring a One in a LKrillion permanently transforms the player's mascot into the **Golden Krill** (`/tiers/krillion-gold.png`).
- **Dark Ocean Spotlight:** The Golden Krill replaces the angler fish in deep waters, casting a warm 92px circular lantern spotlight (`rgba(255, 225, 135, 0.58)`) with subtle breathing pulses and trailing golden stardust sparkles.

#### 3. Procedural Web Audio API ([`sfx.ts`](./KrillionClone/src/lib/media/sfx.ts))
- Zero external MP3 or WAV audio assets.
- Real-time procedural audio synthesis using oscillators, bandpass/lowpass biquad filters, and white noise buffers:
  - *Weather Ambience:* Continuous surface wind, gentle rain wash, deep ocean sub-bass rumble, and synced thunder cracks.
  - *Game Sound Effects:* Mechanical typewriter keystrokes, submerged descent chimes, depth milestone pings, buzzer rejects, and the majestic One in a LKrillion victory arpeggio (`[784Hz, 988Hz, 1175Hz, 1568Hz]`).

---

### Security, Rate-Limiting & Jailing

Located in [`src/lib/security/rate-limit.ts`](./KrillionClone/src/lib/security/rate-limit.ts) and [`src/lib/cache/redis.ts`](./KrillionClone/src/lib/cache/redis.ts):

- **Sliding-Window Rate Limiting:**
  - Standard answer submissions: capped at **6 requests per 10 seconds** per IP / session.
- **15-Minute Auto-Jail:**
  - Automated bot-like bursts or rapid-fire submissions automatically place the offending IP in a temporary 15-minute jail (`jail:<ip>` Redis key with TTL).
  - Subsequent requests return HTTP 429 Too Many Requests with remaining jail duration.
- **30-Day Display Name Cooldown:**
  - Display name updates are strictly limited to once every 30 days (`lastDisplayNameChangeAt` database timestamp).
  - Enforced at both the database and UI levels.
- **Leaderboard Cache Invalidation:**
  - Daily leaderboards are cached in Redis for high-concurrency read efficiency.
  - Caches are automatically purged upon dive completion or display name updates.

---

### API Reference

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/today` | `GET` | Returns today's active daily dive metadata, prompt IDs, and round configs |
| `/api/next-dive` | `GET` | Returns seconds and timestamp remaining until midnight (12:00 AM EST) |
| `/api/dive/start` | `POST` | Initializes an active daily dive session for the current player |
| `/api/check-answer` | `POST` | Validates submitted answer, matches canonical form, and calculates tier score |
| `/api/reveal` | `GET` | Retrieves full tier answer breakdown and gem unlocks for completed rounds |
| `/api/leaderboards` | `GET` | Returns top daily and all-time player rankings (cached in Redis) |
| `/api/account` | `GET` | Returns player profile, total dives, average score, and display name history |
| `/api/account/display-name` | `POST` | Updates player display name (enforces 30-day cooldown) |
| `/api/auth/google` | `GET` | Initiates Google OAuth 2.0 authorization flow |
| `/api/auth/google/callback` | `GET` | Handles OAuth redirect, creates/updates user, and sets signed session cookie |
| `/api/auth/logout` | `POST` | Clears player session cookies |
| `/api/unlimited/start` | `POST` | Generates a new unranked unlimited session |
| `/api/unlimited/check-answer`| `POST` | Evaluates answers for unlimited mode |
| `/api/unlimited/reveal` | `GET` | Reveals answers for unlimited mode |

---

### License & Attribution

- **Game Design & Concept:** Based on [*Krillion*](https://krillion.io).
- **Clone Implementation:** Built for research, performance benchmarking, and offline gameplay.
