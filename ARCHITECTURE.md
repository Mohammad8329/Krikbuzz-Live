# Architecture

```mermaid
flowchart LR
  Web[React app] -->|REST| API
  Web <-->|WebSocket| Hub
  Sim[Simulator: one leader] --> DB[(Postgres)]
  Sim --> Redis[(Redis pub/sub)]
  Redis --> Hub
  Sim -. async .-> AI[Commentary worker] --> LLM
  API --> DB
  API --> LLM
```

## Data model
- users(id, email unique, password_hash, name, role)
- matches(id, teams, players, status, cycle)
- balls(match_id, seq, cycle, innings, over, ball, batter, bowler, runs_bat, extras, extra_type, wicket, legal), unique(match_id, seq)
- commentary(facts_hash, text); ball_commentary(match_id, seq, text)
- predictions(user_id, match_id, cycle, innings, over, bucket, points), unique(user_id, match_id, cycle, innings, over)
- chat_messages(id, match_id, user_id, text, created_at)

Keep the last 3 cycles of balls so the database doesn't grow without limit.

## Ball pipeline
Simulator -> insert ball -> publish -> every hub instance broadcasts. A Postgres advisory lock makes sure only one instance simulates.

## Replay without gaps
On connect: (1) subscribe the socket and buffer live balls, (2) query balls with seq > since and send in order, (3) flush the buffer, skipping seq already sent. The client also ignores duplicates and reconnects from its last seq if it sees a gap.

## WebSocket messages
`ball`, `commentary` (refers to a ball's seq), `chat`, `leaderboard`, `summary`.

## AI
**Commentary:** the ball goes out first, the line follows. Lines are cached by a hash of the ball facts. The seeded match repeats, so later cycles mostly reuse the cache. This matters because a ball every 2.5 s is about 35,000 a day, which can exhaust an LLM quota. If the call fails or times out, use a template line (mark it as not AI).

**Ask:** the LLM only picks a query and its arguments from a fixed list (score, run rate, top scorer, batter stats, bowler figures, best bowler, last wicket, partnership, boundaries). The server validates that, runs SQL on the current cycle and writes the sentence from a template. The LLM never supplies a number. No matching query means a polite refusal.

**Moderation:** word list first, then the LLM with a short timeout. If the LLM is down, the word list still applies.

## Trade-offs
- One service: simple deploy, but API and sockets scale together.
- Fixed Ask queries: narrow, but no invented stats.
- Rate limit in Redis so it holds across instances.

## At 100,000 fans
What breaks first is likely the WebSocket layer: connection memory and fan-out per instance, followed by a reconnect storm hitting the database. Fixes: more hub instances behind a load balancer, recent balls cached in Redis for replay, jittered reconnect backoff, batched chat. Also Redis bandwidth and LLM limits on /ask and chat moderation. These are estimates until load tested.
