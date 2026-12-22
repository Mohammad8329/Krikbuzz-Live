import { describe, expect, it } from 'vitest';
import type { PublicUser } from '@krikbuzz/shared';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { signToken, verifyToken } from '../src/auth/token.js';

const SECRET = 'unit-test-secret-with-plenty-of-length';
const SAMPLE_USER: PublicUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'fan@example.com',
  name: 'Fan One',
  role: 'fan',
};

describe('password helpers', () => {
  it('hashes and verifies matching passwords', async () => {
    const hash = await hashPassword('SecretPass123!', 4);
    expect(hash).not.toBe('SecretPass123!');
    expect(await verifyPassword('SecretPass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!', hash)).toBe(false);
  });
});

describe('JWT helpers', () => {
  it('signs and verifies a valid user token', () => {
    const token = signToken(SAMPLE_USER, SECRET, '1h');
    expect(verifyToken(token, SECRET)).toEqual(SAMPLE_USER);
  });

  it('rejects tokens signed with a different secret or tampered payload', () => {
    const token = signToken(SAMPLE_USER, SECRET, '1h');
    expect(verifyToken(token, 'another-secret-that-does-not-match')).toBeNull();

    const parts = token.split('.');
    parts[1] = Buffer.from(JSON.stringify({ ...SAMPLE_USER, sub: SAMPLE_USER.id, role: 'admin' })).toString('base64url');
    expect(verifyToken(parts.join('.'), SECRET)).toBeNull();
  });

  it('rejects expired tokens', () => {
    const token = signToken(SAMPLE_USER, SECRET, '-10s');
    expect(verifyToken(token, SECRET)).toBeNull();
  });
});
