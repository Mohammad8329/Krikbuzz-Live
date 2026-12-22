import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicUser } from '@krikbuzz/shared';
import { createApp } from '../src/app.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import {
  DuplicateEmailError,
  type CreateUserInput,
  type StoredUser,
  type UpsertAdminInput,
  type UserRepository,
} from '../src/repositories/userRepository.js';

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

describe('Phase 1 HTTP API', () => {
  let repo: UserRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    repo = createInMemoryUserRepository();
    await seedAdmin(
      repo,
      { email: 'admin@example.com', password: 'AdminPassword123!', name: 'Match Admin' },
      TEST_BCRYPT_ROUNDS,
    );
    app = createApp({
      userRepository: repo,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
      bcryptRounds: TEST_BCRYPT_ROUNDS,
    });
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

  it('POST /api/matches/demo/simulate allows seeded admin through role guard', async () => {
    const login = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPassword123!',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('admin');

    const badAction = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ action: 'explode' });
    expect(badAction.status).toBe(400);

    const validAction = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ action: 'step' });
    expect(validAction.status).toBe(501);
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
