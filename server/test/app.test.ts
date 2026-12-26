import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  scorePrediction,
  type BallRecord,
  type ChatMessage,
  type LeaderboardEntry,
  type MatchStatus,
  type PredictionRecord,
  type PublicUser,
} from '@krikbuzz/shared';
import { createApp } from '../src/app.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { ChatRepository, CreateChatMessageInput } from '../src/repositories/chatRepository.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import {
  DuplicatePredictionError,
  type CreatePredictionInput,
  type PredictionRepository,
} from '../src/repositories/predictionRepository.js';
import {
  DuplicateEmailError,
  type CreateUserInput,
  type StoredUser,
  type UpsertAdminInput,
  type UserRepository,
} from '../src/repositories/userRepository.js';
import { createAskService, REFUSAL_MESSAGE } from '../src/services/askService.js';
import type { GeminiClient } from '../src/services/geminiClient.js';
import { scoreCompletedOverIfNeeded } from '../src/services/predictionScorer.js';
import { createInMemoryRateLimiter } from '../src/services/rateLimiter.js';
import {
  createSimulatorManager,
  type SimulatorManager,
} from '../src/services/simulatorManager.js';

const TEST_JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';
const TEST_BCRYPT_ROUNDS = 4;

function createInMemoryUserRepository(): { repo: UserRepository; byId: Map<string, StoredUser> } {
  const byEmail = new Map<string, StoredUser>();
  const byId = new Map<string, StoredUser>();

  const repo: UserRepository = {
    async findByEmail(email: string): Promise<StoredUser | null> {
      return byEmail.get(email.trim().toLowerCase()) ?? null;
    },

    async findById(id: string): Promise<StoredUser | null> {
      return byId.get(id) ?? null;
    },

    async create(input: CreateUserInput): Promise<PublicUser> {
      const key = input.email.trim().toLowerCase();
      if (byEmail.has(key)) {
        throw new DuplicateEmailError();
      }
      const user: StoredUser = {
        id: randomUUID(),
        email: key,
        passwordHash: input.passwordHash,
        name: input.name.trim(),
        role: input.role,
        isBanned: false,
      };
      byEmail.set(key, user);
      byId.set(user.id, user);
      return { id: user.id, email: user.email, name: user.name, role: user.role, isBanned: false };
    },

    async upsertAdmin(input: UpsertAdminInput): Promise<PublicUser> {
      const key = input.email.trim().toLowerCase();
      const existing = byEmail.get(key);
      const user: StoredUser = {
        id: existing?.id ?? randomUUID(),
        email: key,
        passwordHash: input.passwordHash,
        name: input.name.trim(),
        role: 'admin',
        isBanned: false,
      };
      byEmail.set(key, user);
      byId.set(user.id, user);
      return { id: user.id, email: user.email, name: user.name, role: user.role, isBanned: false };
    },

    async listFans() {
      return [...byId.values()]
        .filter((u) => u.role === 'fan')
        .map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: 'fan' as const,
          isBanned: u.isBanned,
          bannedAt: u.isBanned ? new Date().toISOString() : null,
        }));
    },

    async setFanBanned(userId: string, banned: boolean) {
      const user = byId.get(userId);
      if (!user || user.role !== 'fan') {
        return null;
      }
      user.isBanned = banned;
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: 'fan' as const,
        isBanned: user.isBanned,
        bannedAt: banned ? new Date().toISOString() : null,
      };
    },
  };

  return { repo, byId };
}

function createInMemoryMatchRepository(): MatchRepository {
  const matches = new Map<string, StoredMatch>();
  const balls: BallRecord[] = [];

  return {
    async ensureDemoMatch(): Promise<StoredMatch> {
      let existing = matches.get(DEMO_MATCH_ID);
      if (!existing) {
        existing = {
          id: DEMO_MATCH_ID,
          teams: DEMO_MATCH_TEAMS,
          players: DEMO_MATCH_PLAYERS,
          status: 'live',
          cycle: 1,
        };
        matches.set(DEMO_MATCH_ID, existing);
      }
      return existing;
    },

    async listMatches(): Promise<StoredMatch[]> {
      return [...matches.values()];
    },

    async findMatchById(id: string): Promise<StoredMatch | null> {
      return matches.get(id) ?? null;
    },

    async getLastSeq(matchId: string): Promise<number> {
      return balls
        .filter((b) => b.matchId === matchId)
        .reduce((max, b) => (b.seq > max ? b.seq : max), 0);
    },

    async getBallsSince(matchId: string, since: number): Promise<BallRecord[]> {
      return balls
        .filter((b) => b.matchId === matchId && b.seq > since)
        .sort((a, b) => a.seq - b.seq);
    },

    async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
      return balls
        .filter((b) => b.matchId === matchId && b.cycle === cycle)
        .sort((a, b) => a.seq - b.seq);
    },

    async insertBall(ball: BallRecord): Promise<BallRecord> {
      balls.push(ball);
      return ball;
    },

    async updateMatchState(matchId: string, cycle: number, status: MatchStatus): Promise<void> {
      const m = matches.get(matchId);
      if (m) {
        matches.set(matchId, { ...m, cycle, status });
      }
    },

    async pruneOldCycles(matchId: string, currentCycle: number, keepCycles = 3): Promise<number> {
      const minCycle = currentCycle - keepCycles + 1;
      const before = balls.length;
      const remaining = balls.filter((b) => !(b.matchId === matchId && b.cycle < minCycle));
      balls.length = 0;
      balls.push(...remaining);
      return before - remaining.length;
    },
  };
}

function createInMemoryPredictionRepository(
  usersById: Map<string, StoredUser>,
): PredictionRepository {
  const predictions: PredictionRecord[] = [];

  return {
    async create(input: CreatePredictionInput): Promise<PredictionRecord> {
      const dup = predictions.find(
        (p) =>
          p.userId === input.userId &&
          p.matchId === input.matchId &&
          p.cycle === input.cycle &&
          p.innings === input.innings &&
          p.over === input.over,
      );
      if (dup) {
        throw new DuplicatePredictionError();
      }
      const record: PredictionRecord = {
        ...input,
        points: null,
      };
      predictions.push(record);
      return record;
    },

    async scoreOver(matchId, cycle, innings, over, actualRuns): Promise<number> {
      let count = 0;
      for (const p of predictions) {
        if (
          p.matchId === matchId &&
          p.cycle === cycle &&
          p.innings === innings &&
          p.over === over &&
          p.points === null
        ) {
          p.points = scorePrediction(p.bucket, actualRuns).points;
          count += 1;
        }
      }
      return count;
    },

    async getLeaderboard(matchId): Promise<LeaderboardEntry[]> {
      const grouped = new Map<string, { points: number; predictions: number }>();
      for (const p of predictions) {
        if (p.matchId !== matchId) continue;
        if (usersById.get(p.userId)?.role === 'admin') continue;
        const curr = grouped.get(p.userId) ?? { points: 0, predictions: 0 };
        curr.points += p.points ?? 0;
        curr.predictions += 1;
        grouped.set(p.userId, curr);
      }

      const entries = [...grouped.entries()].map(([userId, data]) => ({
        userId,
        name: usersById.get(userId)?.name ?? 'Fan',
        points: data.points,
        predictions: data.predictions,
      }));
      entries.sort(
        (a, b) =>
          b.points - a.points || b.predictions - a.predictions || a.name.localeCompare(b.name),
      );
      return entries.map((e, i) => ({ rank: i + 1, ...e }));
    },
  };
}

function createInMemoryChatRepository(): { repo: ChatRepository; messages: ChatMessage[] } {
  const messages: ChatMessage[] = [];
  const repo: ChatRepository = {
    async create(input: CreateChatMessageInput): Promise<ChatMessage> {
      const message: ChatMessage = {
        id: randomUUID(),
        matchId: input.matchId,
        userId: input.userId,
        userName: input.userName,
        text: input.text,
        createdAt: new Date().toISOString(),
      };
      messages.push(message);
      return message;
    },

    async listRecent(matchId: string, limit = 30): Promise<ChatMessage[]> {
      return messages.filter((m) => m.matchId === matchId).slice(-limit);
    },
  };
  return { repo, messages };
}

describe('HTTP API (Phases 1–4)', () => {
  let userRepo: UserRepository;
  let matchRepo: MatchRepository;
  let predictionRepo: PredictionRepository;
  let chatRepo: ChatRepository;
  let chatMessages: ChatMessage[];
  let broadcastChats: ChatMessage[];
  let simulator: SimulatorManager;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    const userStore = createInMemoryUserRepository();
    userRepo = userStore.repo;
    matchRepo = createInMemoryMatchRepository();
    predictionRepo = createInMemoryPredictionRepository(userStore.byId);
    const chatStore = createInMemoryChatRepository();
    chatRepo = chatStore.repo;
    chatMessages = chatStore.messages;
    broadcastChats = [];

    await matchRepo.ensureDemoMatch();
    simulator = createSimulatorManager({
      matchRepository: matchRepo,
      intervalMs: 60_000,
      seed: 42,
      onBall: async (ball, meta) => {
        await scoreCompletedOverIfNeeded(ball, meta, matchRepo, predictionRepo);
      },
    });
    await seedAdmin(
      userRepo,
      { email: 'admin@example.com', password: 'AdminPassword123!', name: 'Match Admin' },
      TEST_BCRYPT_ROUNDS,
    );
    const offlineGemini: GeminiClient = {
      isConfigured: () => false,
      generateText: async () => null,
    };
    const fakeAskService = createAskService({
      geminiClient: offlineGemini,
      model: 'gemini-3.1-flash-lite',
      statsRepository: {
        async getCurrentInnings() {
          return 1;
        },
        async getScore(_m, _c, innings) {
          return { innings, runs: 10, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 10 };
        },
        async getTopScorer() {
          return {
            batter: 'R. Sharma',
            innings: 1,
            runs: 10,
            ballsFaced: 6,
            fours: 2,
            sixes: 0,
            out: false,
          };
        },
        async getBatterStats() {
          return null;
        },
        async getBowlerFigures() {
          return null;
        },
        async getBestBowler() {
          return null;
        },
        async getLastWicket() {
          return null;
        },
        async getPartnership() {
          return { innings: 1, runs: 10, balls: 6, batters: ['R. Sharma', 'I. Kishan'] };
        },
        async getBoundaries() {
          return { innings: 1, fours: 2, sixes: 0, totalBoundaries: 2 };
        },
        async getBestOver() {
          return { over: 1, runs: 10 };
        },
      },
    });
    app = createApp({
      userRepository: userRepo,
      matchRepository: matchRepo,
      predictionRepository: predictionRepo,
      chatRepository: chatRepo,
      chatRateLimiter: createInMemoryRateLimiter({ limit: 5, windowMs: 10_000 }),
      askService: fakeAskService,
      simulatorManager: simulator,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
      bcryptRounds: TEST_BCRYPT_ROUNDS,
      onChat: (msg) => {
        broadcastChats.push(msg);
      },
    });
  });

  afterEach(() => {
    simulator.stopAll();
  });

  async function signupFan(email = 'fan@example.com', name = 'Asha') {
    const res = await request(app).post('/api/auth/signup').send({
      email,
      password: 'StrongPassword123!',
      name,
    });
    return res.body as { token: string; user: PublicUser };
  }

  it('GET /api/health returns ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /api/auth/signup creates a fan and ignores role spoofing', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: '  Fan@Example.COM ',
      password: 'StrongPassword123!',
      name: '  Asha  ',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      email: 'fan@example.com',
      name: 'Asha',
      role: 'fan',
    });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(res.body.user).not.toHaveProperty('password_hash');
  });

  it('POST /api/auth/signup rejects duplicate email (case-insensitive) with 409', async () => {
    await request(app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password: 'StrongPassword123!',
      name: 'First',
    });

    const res = await request(app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password: 'OtherPassword123!',
      name: 'Second',
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already exists/i);
  });

  it('POST /api/auth/signup validates input and returns 400', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: 'short',
      name: '   ',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid signup details');
    expect(res.body.details.length).toBeGreaterThanOrEqual(3);
  });

  it('POST /api/auth/login succeeds with valid credentials', async () => {
    await signupFan('player@example.com', 'Ravi');

    const res = await request(app).post('/api/auth/login').send({
      email: 'PLAYER@example.com',
      password: 'StrongPassword123!',
    });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      email: 'player@example.com',
      name: 'Ravi',
      role: 'fan',
    });
  });

  it('POST /api/auth/login returns the same 401 error for unknown email and wrong password', async () => {
    const unknownRes = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'StrongPassword123!',
    });
    const wrongPassRes = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'WrongPassword!',
    });

    expect(unknownRes.status).toBe(401);
    expect(wrongPassRes.status).toBe(401);
    expect(unknownRes.body).toEqual(wrongPassRes.body);
  });

  it('POST /api/matches/demo/simulate rejects unauthenticated and invalid tokens with 401', async () => {
    const noAuth = await request(app)
      .post('/api/matches/demo/simulate')
      .send({ action: 'step' });
    expect(noAuth.status).toBe(401);

    const badAuth = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .send({ action: 'step' });
    expect(badAuth.status).toBe(401);
  });

  it('POST /api/matches/demo/simulate returns 403 for a fan even if they tried to spoof admin on signup', async () => {
    const signup = await request(app).post('/api/auth/signup').send({
      email: 'sneaky@example.com',
      password: 'StrongPassword123!',
      name: 'Sneaky Fan',
      role: 'admin',
    });

    const res = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .send({ action: 'step' });

    expect(res.status).toBe(403);
  });

  it('POST /api/matches/demo/simulate lets admin step, start, and stop the simulator', async () => {
    const login = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPassword123!',
    });
    const authHeader = `Bearer ${login.body.token}`;

    const badAction = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'explode' });
    expect(badAction.status).toBe(400);

    const missingMatch = await request(app)
      .post('/api/matches/nonexistent/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'step' });
    expect(missingMatch.status).toBe(404);

    const step1 = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'step' });
    expect(step1.status).toBe(200);
    expect(step1.body.ball.seq).toBe(1);

    const step2 = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'step' });
    expect(step2.status).toBe(200);
    expect(step2.body.ball.seq).toBe(2);

    const startRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'start' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.running).toBe(true);

    const stopRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'stop' });
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.running).toBe(false);
  });

  it('GET /api/matches and GET /api/matches/:id/balls?since=<seq> return public match and ball feed data', async () => {
    const login = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPassword123!',
    });
    const authHeader = `Bearer ${login.body.token}`;

    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'step' });
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', authHeader)
      .send({ action: 'step' });

    const matchesRes = await request(app).get('/api/matches');
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches[0].lastSeq).toBe(2);

    const afterOne = await request(app).get('/api/matches/demo/balls?since=1');
    expect(afterOne.status).toBe(200);
    expect(afterOne.body.balls.map((b: BallRecord) => b.seq)).toEqual([2]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badSince.status).toBe(400);

    const missing = await request(app).get('/api/matches/unknown/balls');
    expect(missing.status).toBe(404);
  });

  it('handles predictions: auth, open over, duplicate 409, locked over 409, scoring & leaderboard', async () => {
    const unauth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(unauth.status).toBe(401);

    const fan1 = await signupFan('fan1@example.com', 'Asha');
    const fan2 = await signupFan('fan2@example.com', 'Ravi');

    const badBody = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1.token}`)
      .send({ innings: 1, over: 1, bucket: '99-100' });
    expect(badBody.status).toBe(400);

    const ok1 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(ok1.status).toBe(201);
    expect(ok1.body.prediction.points).toBeNull();

    // Duplicate prediction for same user + cycle + innings + over -> 409
    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1.token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(dup.status).toBe(409);

    // Another user predicts over 1 before it starts -> 201
    const ok2 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(ok2.status).toBe(201);

    // Simulate 1 ball into over 1 -> over 1 is now locked!
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPassword123!',
    });
    const adminHeader = `Bearer ${adminLogin.body.token}`;
    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', adminHeader)
      .send({ action: 'step' });

    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(locked.status).toBe(409);

    // Directly finish scoring over 1 with 8 runs -> fan1 exact (10), fan2 adjacent (3)
    const scored = await predictionRepo.scoreOver('demo', 1, 1, 1, 8);
    expect(scored).toBe(2);

    const boardRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(boardRes.status).toBe(200);
    expect(boardRes.body.leaderboard).toEqual([
      { rank: 1, userId: fan1.user.id, name: 'Asha', points: 10, predictions: 1 },
      { rank: 2, userId: fan2.user.id, name: 'Ravi', points: 3, predictions: 1 },
    ]);
  });

  it('handles chat: auth, abuse 422, rate limit 429 on 6th message, and plain text broadcast', async () => {
    const unauth = await request(app)
      .post('/api/matches/demo/chat')
      .send({ text: 'Hello' });
    expect(unauth.status).toBe(401);

    const fan = await signupFan('chatter@example.com', 'Meera');
    const authHeader = `Bearer ${fan.token}`;

    // Abusive message -> 422, not stored or broadcast
    const abuse = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', authHeader)
      .send({ text: 'what a bitch shot' });
    expect(abuse.status).toBe(422);
    expect(chatMessages).toHaveLength(0);
    expect(broadcastChats).toHaveLength(0);

    // Note: the abuse attempt counted as #1 in the 5/10s window; send 4 more allowed msgs
    for (let i = 1; i <= 4; i++) {
      const ok = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', authHeader)
        .send({ text: i === 1 ? '<script>alert(1)</script>' : `Go team ${i}!` });
      expect(ok.status).toBe(201);
    }
    expect(chatMessages[0]?.text).toBe('<script>alert(1)</script>');
    expect(broadcastChats).toHaveLength(4);

    // 6th message within 10s -> 429
    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', authHeader)
      .send({ text: 'One too many!' });
    expect(sixth.status).toBe(429);
    expect(sixth.headers['retry-after']).toBeDefined();
  });

  it('POST /api/matches/demo/ask enforces auth, answers from DB, and refuses predictions', async () => {
    const unauth = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(unauth.status).toBe(401);

    const fan = await signupFan('asker@example.com', 'Kiran');
    const authHeader = `Bearer ${fan.token}`;

    const bad = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', authHeader)
      .send({ question: '' });
    expect(bad.status).toBe(400);

    const topRes = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', authHeader)
      .send({ question: 'Who is the top scorer?' });
    expect(topRes.status).toBe(200);
    expect(topRes.body.answer).toContain('R. Sharma');
    expect(topRes.body.answer).toContain('10 runs');

    const refuseRes = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', authHeader)
      .send({ question: 'Who will win?' });
    expect(refuseRes.status).toBe(200);
    expect(refuseRes.body.answer).toBe(REFUSAL_MESSAGE);
  });

  it('blocks admins from predicting and excludes them from the leaderboard', async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'AdminPassword123!' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token as string;
    const adminId = adminLogin.body.user.id as string;

    const predRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ innings: 1, over: 5, bucket: '6-10' });
    expect(predRes.status).toBe(403);
    expect(predRes.body.error).toMatch(/admins cannot make predictions/i);

    const boardRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(boardRes.status).toBe(200);
    expect(
      (boardRes.body.leaderboard as LeaderboardEntry[]).some((entry) => entry.userId === adminId),
    ).toBe(false);
  });

  it('allows admin to list, ban, and unban fans while blocking banned fans from login, chat, and predictions', async () => {
    const fan = await signupFan('banme@example.com', 'Rohan');
    const fanAuth = `Bearer ${fan.token}`;

    const fanListForbidden = await request(app)
      .get('/api/admin/users')
      .set('Authorization', fanAuth);
    expect(fanListForbidden.status).toBe(403);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: 'AdminPassword123!' });
    const adminAuth = `Bearer ${adminLogin.body.token as string}`;

    const listRes = await request(app).get('/api/admin/users').set('Authorization', adminAuth);
    expect(listRes.status).toBe(200);
    expect(listRes.body.fans).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: fan.user.id,
          email: 'banme@example.com',
          isBanned: false,
        }),
      ]),
    );

    // Ban the fan
    const banRes = await request(app)
      .patch(`/api/admin/users/${fan.user.id}/ban`)
      .set('Authorization', adminAuth)
      .send({ banned: true });
    expect(banRes.status).toBe(200);
    expect(banRes.body.fan.isBanned).toBe(true);

    // Cannot ban admin account
    const banAdminRes = await request(app)
      .patch(`/api/admin/users/${adminLogin.body.user.id as string}/ban`)
      .set('Authorization', adminAuth)
      .send({ banned: true });
    expect(banAdminRes.status).toBe(404);

    // Banned fan blocked from login, chat, and predictions immediately
    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'banme@example.com', password: 'StrongPassword123!' });
    expect(relogin.status).toBe(403);

    const blockedChat = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', fanAuth)
      .send({ text: 'Hello' });
    expect(blockedChat.status).toBe(403);

    const blockedPred = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', fanAuth)
      .send({ innings: 1, over: 5, bucket: '0-5' });
    expect(blockedPred.status).toBe(403);

    // Unban restores access
    const unbanRes = await request(app)
      .patch(`/api/admin/users/${fan.user.id}/ban`)
      .set('Authorization', adminAuth)
      .send({ banned: false });
    expect(unbanRes.status).toBe(200);
    expect(unbanRes.body.fan.isBanned).toBe(false);

    const restoredLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'banme@example.com', password: 'StrongPassword123!' });
    expect(restoredLogin.status).toBe(200);

    const restoredChat = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', fanAuth)
      .send({ text: 'Back in the game!' });
    expect(restoredChat.status).toBe(201);
  });

  it('returns 404 for unknown /api routes and 400 for malformed JSON', async () => {
    const notFound = await request(app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);

    const malformed = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ error: 'Malformed JSON body' });
  });
});
