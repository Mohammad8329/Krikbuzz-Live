import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BallRecord, MatchStatus, PublicUser } from '@krikbuzz/shared';
import { createApp } from '../src/app.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import {
  DuplicateEmailError,
  type CreateUserInput,
  type StoredUser,
  type UpsertAdminInput,
  type UserRepository,
} from '../src/repositories/userRepository.js';
import {
  createSimulatorManager,
  type SimulatorManager,
} from '../src/services/simulatorManager.js';

const TEST_JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';
const TEST_BCRYPT_ROUNDS = 4;

function createInMemoryUserRepository(): UserRepository {
  const byEmail = new Map<string, StoredUser>();

  return {
    async findByEmail(email: string): Promise<StoredUser | null> {
      return byEmail.get(email.trim().toLowerCase()) ?? null;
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
      };
      byEmail.set(key, user);
      return { id: user.id, email: user.email, name: user.name, role: user.role };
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
      };
      byEmail.set(key, user);
      return { id: user.id, email: user.email, name: user.name, role: user.role };
    },
  };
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

describe('HTTP API (Phase 1 & Phase 2)', () => {
  let userRepo: UserRepository;
  let matchRepo: MatchRepository;
  let simulator: SimulatorManager;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    userRepo = createInMemoryUserRepository();
    matchRepo = createInMemoryMatchRepository();
    await matchRepo.ensureDemoMatch();
    simulator = createSimulatorManager({
      matchRepository: matchRepo,
      intervalMs: 60_000,
      seed: 42,
    });
    await seedAdmin(
      userRepo,
      { email: 'admin@example.com', password: 'AdminPassword123!', name: 'Match Admin' },
      TEST_BCRYPT_ROUNDS,
    );
    app = createApp({
      userRepository: userRepo,
      matchRepository: matchRepo,
      simulatorManager: simulator,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
      bcryptRounds: TEST_BCRYPT_ROUNDS,
    });
  });

  afterEach(() => {
    simulator.stopAll();
  });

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
    await request(app).post('/api/auth/signup').send({
      email: 'player@example.com',
      password: 'StrongPassword123!',
      name: 'Ravi',
    });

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
    expect(login.status).toBe(200);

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
    expect(matchesRes.body.matches).toHaveLength(1);
    expect(matchesRes.body.matches[0].id).toBe('demo');
    expect(matchesRes.body.matches[0].lastSeq).toBe(2);

    const allBalls = await request(app).get('/api/matches/demo/balls?since=0');
    expect(allBalls.status).toBe(200);
    expect(allBalls.body.balls.map((b: BallRecord) => b.seq)).toEqual([1, 2]);

    const afterOne = await request(app).get('/api/matches/demo/balls?since=1');
    expect(afterOne.status).toBe(200);
    expect(afterOne.body.balls.map((b: BallRecord) => b.seq)).toEqual([2]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badSince.status).toBe(400);

    const missing = await request(app).get('/api/matches/unknown/balls');
    expect(missing.status).toBe(404);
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
