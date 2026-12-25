# Plan (deadline Sun 27 Dec, 11:59 PM IST)

## Phase 1: skeleton, auth, deploy (Tue 22)
- [x] Workspaces, migrations, health, signup, login, role middleware, admin seed
- [x] Deploy
Check: live /api/health works; a fan gets 403 on /simulate.

## Phase 2: simulator and live feed (Wed 23)
- [x] Seeded simulator, ball storage, scoring functions, /matches, /balls, /simulate
Check: unit tests for wides, no-balls, wickets, over end, innings end, loop.

## Phase 3: realtime (Wed 23)
- [x] /ws with replay then live; client reconnect with backoff; scoreboard and feed
- [x] `scripts/loadtest.ts`: 50 clients, reports max latency, gaps and duplicates
Check: against the LIVE link, all under 1 s; turn off network, reconnect, no missing seq.

## Phase 4: predictions and chat (Thu 24)
- [x] Predictions, locking, scoring, leaderboard
- [x] Chat, rate limit, moderation
Check: locked over rejected; duplicate 409; 6th message 429; abuse 422.

## Phase 5: AI (Fri 25)
- [x] Commentary queue with cache and fallback; /ask; innings summary
Check: "who is the top scorer?" matches the database; "who will win?" is refused; the feed keeps going with a wrong API key.

## Phase 6: scale and polish (Sat 26)
- [x] Redis pub/sub, run 2 instances locally, one simulator leader
- [x] UI states and accessibility, contract tests, PWA if time
Check: a client on instance B gets balls produced by instance A.

## Phase 7: submit (Sun 27, finish by evening)
- [ ] README: setup, .env.example, test logins (fan and admin), feature status, AI usage log
- [ ] ARCHITECTURE.md matches what was actually built
- [ ] No secrets in git history; live link works in incognito; host stays up until 31 Jan
