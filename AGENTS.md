# Rules for the coding agent

Project: Krikbuzz Live. Spec: docs/PRD.md. Design: ARCHITECTURE.md. Plan: docs/TASKS.md.

## Stack
- TypeScript (strict), npm workspaces: `web/`, `server/`, `shared/`
- web: React + Vite, mobile-first CSS
- server: Node, Express, `ws`, `pg` with SQL migrations, zod, ioredis, bcrypt, JWT
- tests: Vitest + Supertest
- One Node service serves the API, /ws and the built web app


## Rules
- Do one phase at a time, then stop.
- Keep endpoint paths, field names and message types exactly as in docs/PRD.md.
- Validate all input. Check roles on the server. Never take `role` from a request.
- Parameterised SQL only. Render chat as text, never HTML.
- No secrets in code or git. Keep `.env.example` current.
- An LLM call must never block the ball pipeline. Every call has a timeout and a fallback.
- Scoring logic lives in pure functions with unit tests.
- Small commits with clear messages. Don't add libraries without saying why.
- If the spec is ambiguous, ask. Don't guess silently.

## Services
- Hosting: one Render web service (Node) for API, /ws and web app
- Database: Supabase Postgres via the session pooler URL
- Pub/sub and rate limits: Render Key Value
- LLM: Gemini. COMMENTARY_MODEL=gemini-3.5-flash-lite (max 10 calls/min, cached); CHAT_ASK_MODEL=gemini-3.1-flash-lite
- Keep all URLs, keys and model names in env vars