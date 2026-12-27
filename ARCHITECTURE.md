# Architecture

```mermaid
flowchart LR
  Web[React + Vite PWA] -->|REST /api/*| API[Express API]
  Web <-->|WebSocket /ws| Hub[WS Hub]
  Sim[Simulator: advisory-lock leader] --> DB[(Supabase Postgres)]
  Sim --> Redis[(Redis pub/sub & rate limits)]
  Redis --> Hub
  Sim -. async .-> AI[Commentary & Summary workers] --> LLM[Gemini API]
  API --> DB
  API --> Redis
  API --> LLM
```

One Node service (`server/`) serves the REST API (`/api/*`), WebSocket server (`/ws`), and the built React web app (`web/dist`).

## Data Model

Defined in SQL migrations `server/migrations/001`–`006`:

- `users(id, email unique lowercase, password_hash, name, role CHECK ('fan'|'admin'), is_banned, banned_at, created_at)`
- `matches(id, teams jsonb, players jsonb, status CHECK ('live'|'paused'), cycle, created_at)`
- `balls(match_id, seq, cycle, innings, over, ball, batter, bowler, runs_bat, extras, extra_type, wicket, legal)`, primary key `(match_id, seq)`, index `(match_id, cycle, seq)`
- `predictions(user_id, match_id, cycle, innings, over, bucket CHECK ('0-5'|'6-10'|'11+'), points CHECK (0|3|10), created_at)`, primary key `(user_id, match_id, cycle, innings, over)`, partial index on pending rows (`points IS NULL`)
- `chat_messages(id, match_id, user_id, text CHECK (char_length 1..4096), created_at)`, index `(match_id, created_at DESC)`
- `commentary(facts_hash primary key, text, created_at)`
- `ball_commentary(match_id, seq, text, is_ai, created_at)`, primary key `(match_id, seq)`

The simulator retains the last 3 cycles of balls to keep database growth bounded.

## Ball Pipeline & Leader Election

`SimulatorManager` → insert ball in Postgres → publish event on Redis pub/sub (or local bus when Redis is absent) → every Hub instance broadcasts to its WebSocket clients.

- A **Postgres advisory lock** (`leaderElection.ts`) ensures only one instance runs the automatic match simulator.
- Admin **Pause / Stop** (`POST /api/matches/:id/simulate` with `{ "action": "stop" }`) persists `status = 'paused'` in `matches`, so the match stays stopped indefinitely across restarts until an admin clicks **Start** (`{ "action": "start" }`).
- When an over completes (`legal && ball === 6`) or an innings ends, `predictionScorer.ts` settles pending predictions in that over and publishes an updated `leaderboard` event (excluding `admin` accounts).

## Replay Without Gaps

On WebSocket connect:
1. Subscribe the socket to live broadcasts and buffer incoming events.
2. Replay stored balls with `seq > since` in order from Postgres (plus recent commentary, chat, leaderboard, and summary).
3. Flush buffered live events, skipping any `seq` already sent.

The React client deduplicates by `seq` (and chat by `id`) and reconnects with exponential backoff from its last seen `seq`.

## Auth, Roles, & Moderation Controls

- Passwords hashed with `bcrypt`; sessions use signed JWTs verified by `createRequireAuth`.
- `POST /api/auth/signup` always assigns `role = 'fan'` on the server (request `role` is ignored).
- `requireRole('admin')` guards `/api/matches/:id/simulate`, `GET /api/admin/users`, and `PATCH /api/admin/users/:id/ban`.
- Admins cannot submit predictions (`403`) and are excluded from `getLeaderboard` (`AND u.role <> 'admin'`).
- Banning a fan sets `is_banned = true` and `banned_at = NOW()` (guarded by `role = 'fan'` so admins cannot be banned). Login, chat, and predictions check ban status against the database and immediately reject banned accounts with `403`.

## WebSocket Messages

`ball`, `commentary` (references a ball's `seq`), `chat`, `leaderboard`, `summary`.

## AI Architecture

All LLM calls run via `geminiClient.ts` with timeouts and safe fallbacks so Gemini issues never block the ball pipeline.

- **Commentary (`COMMENTARY_MODEL`, max 10 calls/min):** Async queue after the ball is published. Lines are cached in `commentary` by SHA-256 `facts_hash` of the ball facts so repeating match cycles reuse cached lines. On timeout (`4 s`), error, or rate limit, deterministic template commentary is stored and sent with `isAi: false`.
- **Ask (`CHAT_ASK_MODEL`):** The LLM only classifies the question into a strict Zod-validated union of 9 intents (`score`, `run_rate`, `top_scorer`, `batter_stats`, `bowler_figures`, `best_bowler`, `last_wicket`, `partnership`, `boundaries`) or `refuse`. The server queries SQL on the current cycle and formats the response from templates — the LLM never supplies numbers. On LLM error/timeout, `pickIntentFallback` handles classification via regex.
- **Chat Moderation (`CHAT_ASK_MODEL`):** Normalized word-list filter (with leetspeak normalization) always runs first. If it passes and Gemini is configured, Gemini checks for hate speech, severe profanity, threats, harassment, or slurs with a `2.5 s` timeout. On error/timeout, the word-list result stands.
- **Innings Summary:** Generated asynchronously when an innings finishes and broadcast via `summary`.

## Frontend Structure

- `web/src/App.tsx`: Shell, theme (`#1E7B42` + black/white light & dark), cross-tab prediction outcome toast, chat-tab `Join the chat ↓` pill, tab routing (mobile bottom nav, desktop top nav).
- `web/src/components/`: `ScoreboardCard`, `FeedTab`, `PredictTab` (with bottom-drawer rules guide), `ChatTab` (fixed-height inline feed, 200-item ring buffer, `4096` char limit, scroll-pause pill), `LeaderboardTab`, `AdminPanel` (Start ↔ Pause/Stop, Step +1 ball, Fan Ban/Unban), `AskWidget` (cricket-ball Match Copilot launcher, hidden on Chat & Admin tabs), `ProfileDrawer`, `AuthModal`, `NavBar`, `TeamLogo`.

## Trade-Offs

- **Single Node service:** Simple deployment on Render, though HTTP API and WebSocket connections scale together.
- **Fixed Ask intents:** Narrower than open-ended chat, but eliminates fabricated stats.
- **Redis rate limiting with in-memory fallback:** Rate limits hold across instances when Redis is up, and chat remains available if Redis temporarily errors.
- **Database ban check on write routes:** Immediate ban revocation without waiting for JWT expiry, at the cost of one primary-key lookup per chat/prediction write.

## At 100,000 Fans

What breaks first is likely the WebSocket layer (connection memory and fan-out per instance), followed by a reconnect storm hitting Postgres. Fixes: scale hub instances behind a load balancer, cache recent balls in Redis for fast replay, jittered reconnect backoff, and batched chat broadcasts. Redis bandwidth and Gemini API quotas for `/ask` and chat moderation would also need monitoring and caching. These are estimates until load tested beyond the 50-client script (`scripts/loadtest.ts`).
