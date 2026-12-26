import { describe, expect, it } from 'vitest';
import { verifyPassword } from '../src/auth/password.js';
import { seedAdmin } from '../src/db/seedAdmin.js';
import type {
  UpsertAdminInput,
  UserRepository,
} from '../src/repositories/userRepository.js';

function createStubRepo() {
  const calls: UpsertAdminInput[] = [];
  const repo: UserRepository = {
    async findByEmail() {
      return null;
    },
    async findById() {
      return null;
    },
    async create() {
      throw new Error('not used');
    },
    async upsertAdmin(input) {
      calls.push(input);
      return {
        id: 'admin-id-1',
        email: input.email,
        name: input.name,
        role: 'admin',
        isBanned: false,
      };
    },
    async listFans() {
      return [];
    },
    async setFanBanned() {
      return null;
    },
  };
  return { repo, calls };
}

describe('seedAdmin', () => {
  it('skips when admin seed config is absent', async () => {
    const { repo, calls } = createStubRepo();
    const result = await seedAdmin(repo, undefined, 4);
    expect(result).toEqual({ action: 'skipped' });
    expect(calls).toHaveLength(0);
  });

  it('hashes password and normalizes email when seeding admin', async () => {
    const { repo, calls } = createStubRepo();
    const result = await seedAdmin(
      repo,
      { email: '  Admin@Example.COM ', password: 'AdminPassword123!', name: '  Boss  ' },
      4,
    );

    expect(result.action).toBe('seeded');
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.email).toBe('admin@example.com');
    expect(call.name).toBe('Boss');
    expect(call.passwordHash).not.toBe('AdminPassword123!');
    expect(await verifyPassword('AdminPassword123!', call.passwordHash)).toBe(true);
  });
});
