# Krikbuzz Live

Real-time T20 cricket live feed, over predictions, fan chat, AI commentary, and stats Q&A — served as a single Node service (REST API, `/ws`, and built React web app).

- **Live URL:** https://krikbuzz-live-f2az.onrender.com/
- **Hosting:** Render (single Node web service)
- **Database:** Supabase Postgres (session pooler URL)
- **Pub/Sub & Rate Limits:** Render Key Value (Redis) with in-memory fallback
- **LLM:** Google Gemini (`COMMENTARY_MODEL` and `CHAT_ASK_MODEL`)

## Tech Stack

- **Monorepo:** TypeScript (strict), npm workspaces: `shared/`, `server/`, `web/`
- **Web (`web/`):** React 19, Vite, plain mobile-first CSS, PWA (`manifest.webmanifest` + `sw.js`)
- **Server (`server/`):** Node >= 20, Express, `ws`, `pg` (SQL migrations), Zod, `ioredis`, `bcrypt`, JWT
- **Tests:** Vitest + Supertest (`21` test files, `80` tests)

## Local Setup

1. **Install dependencies** (from the repo root):
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your values. Never commit `.env`.
   See [`.env.example`](.env.example) for the full list:
   - `NODE_ENV`, `PORT`
   - `DATABASE_URL`, `DATABASE_SSL` (`false` for local Docker Postgres, `true` for Supabase)
   - `JWT_SECRET` (at least 32 random chars), `JWT_EXPIRES_IN`
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` (optional; if all three are set, the admin user is upserted on boot)
   - `REDIS_URL` (e.g. `redis://localhost:6379` locally or Render internal Key Value URL)
   - `GEMINI_API_KEY`, `COMMENTARY_MODEL` (`gemini-3.5-flash-lite`), `CHAT_ASK_MODEL` (`gemini-3.1-flash-lite`)

3. **Run database migrations:**
   ```bash
   npm run migrate
   ```
   Applies SQL migrations `001` through `006` in `server/migrations/`:
   - `001_create_users.sql`
   - `002_create_matches_and_balls.sql`
   - `003_create_predictions_and_chat.sql`
   - `004_create_commentary.sql`
   - `005_expand_chat_length.sql` (chat max length `300` → `4096`)
   - `006_add_user_ban.sql` (`is_banned`, `banned_at` on `users`)

4. **Start in development:**
   Run the server and web dev server in two terminals:
   ```bash
   npm run dev:server
   npm run dev:web
   ```

5. **Production build & start:**
   ```bash
   npm run build
   npm start
   ```
   `npm start` serves the REST API (`/api/*`), WebSocket (`/ws`), and built frontend (`web/dist`) from one port.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev:server` | Watch and run the Express + WebSocket server (`tsx watch`) |
| `npm run dev:web` | Run the Vite React dev server |
| `npm run build` | Build `shared`, `server`, and `web` |
| `npm run typecheck` | Typecheck `shared`, `server`, and `web` |
| `npm test` | Build `shared` and run Vitest + Supertest suite |
| `npm run migrate` | Run pending SQL migrations in `server/migrations/` |
| `npm run loadtest` | Run `scripts/loadtest.ts` (50 concurrent WebSocket clients) |
| `npm start` | Start the compiled server (`server/dist/index.js`) |

## Test Logins

No real passwords are stored in this repository.

- **Fan account:** Create any fan account directly from the app via **Sign in → Sign up** (or `POST /api/auth/signup`). The server always assigns `role: "fan"` and ignores any `role` field in the request body.
- **Admin account:** Configured via `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` in the host/local environment and upserted automatically on server startup. Admins have access to the **Admin** tab (`/api/matches/:id/simulate`, `/api/admin/users`, `/api/admin/users/:id/ban`), cannot submit predictions, and are excluded from the leaderboard.

## Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| Auth & roles (JWT + bcrypt) | Done | Signup (always `fan`), login, role middleware, startup admin seed |
| Seeded match simulator & scoring | Done | Pure scoring functions, wides/no-balls/wickets/overs/innings/loop, persistent Postgres pause/stop |
| Realtime `/ws` feed & replay | Done | Replay from `since=<seq>` with buffer/dedup, exponential backoff reconnect, 50-client load test script |
| Over predictions & leaderboard | Done | `0-5`, `6-10`, `11+` buckets; exact `+10`, adjacent `+3`, miss `0`; lock on first ball; duplicate `409`; bottom-drawer guide; cross-tab outcome notifications |
| Live fan chat & moderation | Done | Inline Twitch-style feed (ring buffer 200), `1–4096` char limit, 5 msg/10s rate limit (`429`), word list + Gemini moderation (`422`), plain-text rendering |
| AI commentary, `/ask`, & summaries | Done | Async commentary queue (10/min, SHA-256 `facts_hash` cache, template fallback); `/ask` fixed 9 intents + refusal + SQL templates; innings summary cards |
| Scale & leader election | Done | Postgres advisory lock (one simulator leader), Redis pub/sub fan-out, Redis rate limiter with in-memory fallback |
| Admin console & fan moderation | Done | Start ↔ Pause/Stop toggle, Step +1 ball, Ban/Unban fans (enforced on login, chat, predictions) |
| UI, accessibility, & PWA | Done | `#1E7B42` + black/white light & dark theme, mobile bottom nav / desktop top nav, Profile drawer, floating Match Copilot widget, contract tests, manifest + service worker |

## API & WebSocket Summary

### REST Endpoints
- `GET /api/health` — service health check
- `POST /api/auth/signup` — create fan account (`role` ignored)
- `POST /api/auth/login` — authenticate user (`403` if banned)
- `GET /api/matches` — list matches and live scoreboards
- `GET /api/matches/:id/balls?since=<seq>` — catch-up ball feed
- `POST /api/matches/:id/predictions` — submit over prediction (fan only, `403` for admin/banned, `409` if started/duplicate)
- `GET /api/matches/:id/leaderboard` — fan leaderboard (excludes admins)
- `POST /api/matches/:id/chat` — send chat message (rate limited `429`, moderated `422`, `403` if banned)
- `POST /api/matches/:id/ask` — factual match Q&A (fixed intents from DB stats)
- `POST /api/matches/:id/simulate` — admin only (`start`, `stop`, `step`)
- `GET /api/admin/users` — admin only; list fan accounts and ban status
- `PATCH /api/admin/users/:id/ban` — admin only; `{ "banned": true | false }`

### WebSocket (`/ws`)
Server message types: `ball`, `commentary`, `chat`, `leaderboard`, `summary`.

## AI Usage Log

### Runtime AI (Gemini)
Every LLM call runs with a timeout and safe fallback so an API error or quota limit never blocks the live ball pipeline:
- **Ball Commentary (`COMMENTARY_MODEL`, default `gemini-3.5-flash-lite`):** Async queue after the ball is published, capped at **10 calls/min**, `4 s` timeout, cached by SHA-256 `facts_hash` of ball facts. Falls back to deterministic template commentary (`isAi: false`).
- **Match Q&A (`CHAT_ASK_MODEL`, default `gemini-3.1-flash-lite`):** LLM only classifies the question into one of 9 fixed intents (`score`, `run_rate`, `top_scorer`, `batter_stats`, `bowler_figures`, `best_bowler`, `last_wicket`, `partnership`, `boundaries`) or `refuse`. Numbers always come from SQL on the current cycle and are formatted with templates. Falls back to regex intent classification (`pickIntentFallback`).
- **Chat Moderation (`CHAT_ASK_MODEL`):** Normalized word list always runs first. If it passes and Gemini is configured, Gemini moderates with a `2.5 s` timeout for hate speech, severe profanity, threats, harassment, or slurs. If Gemini fails/times out, the word-list result stands.
- **Innings Summary:** Generated asynchronously when an innings finishes and broadcast as a `summary` event.

### Development AI Assistance
Built incrementally with AI coding assistance (following `AGENTS.md`, `docs/PRD.md`, `ARCHITECTURE.md`, and `docs/TASKS.md`), with all changes verified through strict TypeScript builds, Vitest/Supertest tests, and manual review.
