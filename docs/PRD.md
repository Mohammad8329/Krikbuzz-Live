# Krikbuzz Live: requirements

A mobile-first live match centre: scoreboard, ball feed, predictions, leaderboard, fan chat, "Ask the match". Demo match id `demo` runs forever.

## Required contract
| Endpoint | Auth | Notes |
|---|---|---|
| GET /api/health | none | `{ "status": "ok" }` |
| POST /api/auth/signup `{email,password,name}` | none | `{token,user}` |
| POST /api/auth/login `{email,password}` | none | `{token,user}` |
| GET /api/matches | none* | |
| GET /api/matches/:id/balls?since=<seq> | none* | `{ "balls": [...] }`, all after seq |
| WS /ws?matchId=<id>&since=<seq> | none* | balls are `"type":"ball"` with increasing integer `seq` |
| POST /api/matches/:id/predictions `{innings,over,bucket}` | Bearer | bucket `0-5`, `6-10`, `11+` |
| GET /api/matches/:id/leaderboard | none* | |
| POST /api/matches/:id/chat `{text}` | Bearer | 429 rate limit, 422 abuse |
| POST /api/matches/:id/ask `{question}` | Bearer | `{ "answer": "..." }` |
| POST /api/matches/:id/simulate | admin | body `{action: "start"|"stop"|"step"}` (our choice) |

\* Assumption: the statement doesn't say, so reads are public.

## Rules
- Roles: `fan` (default), `admin` (seeded from env vars).
- Scoreboard: runs, wickets, overs counting legal balls only, run rate = runs / (legal balls / 6). Wides and no-balls add runs but not balls.
- Simulator: one delivery every 2.5 s (requirement: at least every 3 s), T20, loops forever, no pauses.
- `seq` never resets. Each replay of the match is a new `cycle`.
- Predictions: overs are numbered from 1. Accepted only for an over that has not started; the UI offers the next one. One per user per cycle+innings+over (second attempt: 409). Exact bucket 10 points, adjacent bucket 3 ("the next one" read as adjacent), otherwise 0. Overs cut short by the innings ending are scored on the runs made.
- Chat: max 5 messages per 10 s per user.
- AI commentary: one line for every ball, from ball data only.
- Ask: answers only from stored data, refuses anything else.
- UI: loading, empty and error states; keyboard use; labelled controls; `aria-live` for score changes; reconnect indicator.
- G2: innings summary with 3 highlights. Bonus (only when all else works): PWA with offline scorecard.

## Before building
Check the submission portal for any required "tool names". The statement mentions them but doesn't list any.
