import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  scorePrediction,
  type BallRecord,
  type ChatMessage,
  type MatchStatus,
  type PredictionRecord,
  type PublicUser,
} from '@krikbuzz/shared';
import { createApp } from '../src/app.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { ChatRepository } from '../src/repositories/chatRepository.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import type { PredictionRepository } from '../src/repositories/predictionRepository.js';
import {
  DuplicateEmailError,
  type StoredUser,
  type UserRepository,
} from '../src/repositories/userRepository.js';
import { createAskService } from '../src/services/askService.js';
import { createInMemoryRateLimiter } from '../src/services/rateLimiter.js';
import { createSimulatorManager } from '../src/services/simulatorManager.js';

function buildContractApp() {
  const users = new Map<string, StoredUser>();
  const balls: BallRecord[] = [];
  const predictions: PredictionRecord[] = [];
  const chats: ChatMessage[] = [];
  const match: StoredMatch = {
    id: DEMO_MATCH_ID,
    teams: DEMO_MATCH_TEAMS,
    players: DEMO_MATCH_PLAYERS,
    status: 'live',
    cycle: 1,
  };

  const userRepository: UserRepository = {
    async findByEmail(email) {
      return [...users.values()].find((u) => u.email === email.trim().toLowerCase()) ?? null;
    },
    async findById(id) {
      return users.get(id) ?? null;
    },
    async create(input): Promise<PublicUser> {
      const email = input.email.trim().toLowerCase();
      if ([...users.values()].some((u) => u.email === email)) throw new DuplicateEmailError();
      const stored: StoredUser = {
        id: randomUUID(),
        email,
        passwordHash: input.passwordHash,
        name: input.name,
        role: input.role,
        isBanned: false,
      };
      users.set(stored.id, stored);
      return { id: stored.id, email: stored.email, name: stored.name, role: stored.role, isBanned: false };
    },
    async upsertAdmin(input): Promise<PublicUser> {
      const stored: StoredUser = {
        id: randomUUID(),
        email: input.email.trim().toLowerCase(),
        passwordHash: input.passwordHash,
        name: input.name,
        role: 'admin',
        isBanned: false,
      };
      users.set(stored.id, stored);
      return { id: stored.id, email: stored.email, name: stored.name, role: stored.role, isBanned: false };
    },
    async listFans() {
      return [...users.values()]
        .filter((u) => u.role === 'fan')
        .map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: 'fan' as const,
          isBanned: u.isBanned,
          bannedAt: null,
        }));
    },
    async setFanBanned(userId, banned) {
      const user = users.get(userId);
      if (!user || user.role !== 'fan') return null;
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

  const matchRepository: MatchRepository = {
    async ensureDemoMatch() {
      return match;
    },
    async listMatches() {
      return [match];
    },
    async findMatchById(id) {
      return id === DEMO_MATCH_ID ? match : null;
    },
    async getLastSeq() {
      return balls.reduce((m, b) => Math.max(m, b.seq), 0);
    },
    async getBallsSince(_id, since) {
      return balls.filter((b) => b.seq > since).sort((a, b) => a.seq - b.seq);
    },
    async getBallsForCycle(_id, cycle) {
      return balls.filter((b) => b.cycle === cycle).sort((a, b) => a.seq - b.seq);
    },
    async insertBall(b) {
      balls.push(b);
      return b;
    },
    async updateMatchState(_id, cycle, status: MatchStatus) {
      match.cycle = cycle;
      match.status = status;
    },
    async pruneOldCycles() {
      return 0;
    },
  };

  const predictionRepository: PredictionRepository = {
    async create(input) {
      const rec: PredictionRecord = { ...input, points: null };
      predictions.push(rec);
      return rec;
    },
    async scoreOver(_m, _c, _i, _o, runs) {
      for (const p of predictions) p.points = scorePrediction(p.bucket, runs).points;
      return predictions.length;
    },
    async getLeaderboard() {
      return [];
    },
  };

  const chatRepository: ChatRepository = {
    async create(input) {
      const msg: ChatMessage = {
        id: randomUUID(),
        matchId: input.matchId,
        userId: input.userId,
        userName: input.userName,
        text: input.text,
        createdAt: new Date().toISOString(),
      };
      chats.push(msg);
      return msg;
    },
    async listRecent() {
      return chats;
    },
  };

  const askService = createAskService({
    geminiClient: { isConfigured: () => false, generateText: async () => null },
    model: 'gemini-3.1-flash-lite',
    statsRepository: {
      async getCurrentInnings() {
        return 1;
      },
      async getScore(_m, _c, innings) {
        return { innings, runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0 };
      },
      async getTopScorer() {
        return null;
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
        return { innings: 1, runs: 0, balls: 0, batters: [] };
      },
      async getBoundaries() {
        return { innings: 1, fours: 0, sixes: 0, totalBoundaries: 0 };
      },
      async getBestOver() {
        return null;
      },
    },
  });

  const simulatorManager = createSimulatorManager({
    matchRepository,
    intervalMs: 60_000,
    seed: 1,
  });

  const app = createApp({
    userRepository,
    matchRepository,
    predictionRepository,
    chatRepository,
    chatRateLimiter: createInMemoryRateLimiter({ limit: 5, windowMs: 10_000 }),
    askService,
    simulatorManager,
    jwtSecret: 'contract-test-secret-that-is-32-chars',
    jwtExpiresIn: '1h',
    bcryptRounds: 4,
  });

  return { app, userRepository };
}

describe('PRD API contract', () => {
  it('matches every endpoint path, auth rule, and response shape in docs/PRD.md', async () => {
    const { app, userRepository } = buildContractApp();
    await seedAdmin(
      userRepository,
      { email: 'admin@krikbuzz.local', password: 'AdminPassword123!', name: 'Admin' },
      4,
    );

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    const signup = await request(app).post('/api/auth/signup').send({
      email: 'fan@krikbuzz.local',
      password: 'FanPassword123!',
      name: 'Fan',
    });
    expect(signup.status).toBe(201);
    expect(signup.body).toHaveProperty('token');
    expect(signup.body).toHaveProperty('user');
    expect(signup.body.user.role).toBe('fan');

    const fanLogin = await request(app).post('/api/auth/login').send({
      email: 'fan@krikbuzz.local',
      password: 'FanPassword123!',
    });
    expect(fanLogin.status).toBe(200);
    expect(fanLogin.body).toHaveProperty('token');
    expect(fanLogin.body).toHaveProperty('user');
    const fanAuth = `Bearer ${fanLogin.body.token}`;

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@krikbuzz.local',
      password: 'AdminPassword123!',
    });
    const adminAuth = `Bearer ${adminLogin.body.token}`;

    expect((await request(app).get('/api/matches')).status).toBe(200);
    const balls = await request(app).get('/api/matches/demo/balls?since=0');
    expect(balls.status).toBe(200);
    expect(Array.isArray(balls.body.balls)).toBe(true);

    expect(
      (
        await request(app)
          .post('/api/matches/demo/predictions')
          .set('Authorization', fanAuth)
          .send({ innings: 1, over: 1, bucket: '0-5' })
      ).status,
    ).toBe(201);

    expect((await request(app).get('/api/matches/demo/leaderboard')).status).toBe(200);

    expect(
      (
        await request(app)
          .post('/api/matches/demo/chat')
          .set('Authorization', fanAuth)
          .send({ text: 'Let us go!' })
      ).status,
    ).toBe(201);

    const ask = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', fanAuth)
      .send({ question: 'Who will win?' });
    expect(ask.status).toBe(200);
    expect(typeof ask.body.answer).toBe('string');

    expect(
      (
        await request(app)
          .post('/api/matches/demo/simulate')
          .set('Authorization', fanAuth)
          .send({ action: 'step' })
      ).status,
    ).toBe(403);

    const sim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', adminAuth)
      .send({ action: 'step' });
    expect(sim.status).toBe(200);
    expect(sim.body.ball.seq).toBe(1);
  });
});
