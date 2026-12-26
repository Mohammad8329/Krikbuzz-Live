import { describe, expect, it, vi } from 'vitest';
import type { QueryResult } from 'pg';
import type { Queryable } from '../src/db/pool.js';
import {
  DuplicateEmailError,
  createUserRepository,
} from '../src/repositories/userRepository.js';

function makeResult<T>(rows: T[]): QueryResult<T & Record<string, unknown>> {
  return {
    rows: rows as (T & Record<string, unknown>)[],
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

describe('createUserRepository', () => {
  it('uses parameterised SQL on create and maps DuplicateEmailError on 23505', async () => {
    const query = vi.fn<Queryable['query']>().mockResolvedValueOnce(
      makeResult([{ id: 'u1', email: 'fan@example.com', name: 'Fan', role: 'fan' }]),
    );
    const repo = createUserRepository({ query });

    const created = await repo.create({
      email: 'FAN@Example.com',
      passwordHash: 'hashed',
      name: 'Fan',
      role: 'fan',
    });

    expect(created).toEqual({
      id: 'u1',
      email: 'fan@example.com',
      name: 'Fan',
      role: 'fan',
      isBanned: false,
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('$1, $2, $3, $4'), [
      'fan@example.com',
      'hashed',
      'Fan',
      'fan',
    ]);

    query.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }));
    await expect(
      repo.create({ email: 'fan@example.com', passwordHash: 'hashed', name: 'Fan', role: 'fan' }),
    ).rejects.toBeInstanceOf(DuplicateEmailError);
  });

  it('uses parameterised SQL on findByEmail and upsertAdmin', async () => {
    const query = vi
      .fn<Queryable['query']>()
      .mockResolvedValueOnce(
        makeResult([
          {
            id: 'u2',
            email: 'admin@example.com',
            password_hash: 'hash2',
            name: 'Admin',
            role: 'admin',
          },
        ]),
      )
      .mockResolvedValueOnce(
        makeResult([{ id: 'u2', email: 'admin@example.com', name: 'Admin', role: 'admin' }]),
      );

    const repo = createUserRepository({ query });
    const found = await repo.findByEmail('  ADMIN@Example.com ');
    expect(found).toEqual({
      id: 'u2',
      email: 'admin@example.com',
      passwordHash: 'hash2',
      name: 'Admin',
      role: 'admin',
      isBanned: false,
    });
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('$1'), ['admin@example.com']);

    const upserted = await repo.upsertAdmin({
      email: 'ADMIN@Example.com',
      passwordHash: 'hash3',
      name: 'Admin',
    });
    expect(upserted).toEqual({
      id: 'u2',
      email: 'admin@example.com',
      name: 'Admin',
      role: 'admin',
      isBanned: false,
    });
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('ON CONFLICT (email)'), [
      'admin@example.com',
      'hash3',
      'Admin',
    ]);
  });
});
