import type { PublicUser, UserRole } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
}

export interface UpsertAdminInput {
  email: string;
  passwordHash: string;
  name: string;
}

export interface UserRepository {
  findByEmail(email: string): Promise<StoredUser | null>;
  create(input: CreateUserInput): Promise<PublicUser>;
  upsertAdmin(input: UpsertAdminInput): Promise<PublicUser>;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
}

interface PublicUserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export class DuplicateEmailError extends Error {
  constructor() {
    super('An account with this email already exists');
    this.name = 'DuplicateEmailError';
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export function createUserRepository(db: Queryable): UserRepository {
  return {
    async findByEmail(email: string): Promise<StoredUser | null> {
      const normalized = email.trim().toLowerCase();
      const result = await db.query<UserRow>(
        'SELECT id, email, password_hash, name, role FROM users WHERE email = $1',
        [normalized],
      );
      const row = result.rows[0];
      if (!row) {
        return null;
      }

      return {
        id: row.id,
        email: row.email,
        passwordHash: row.password_hash,
        name: row.name,
        role: row.role,
      };
    },

    async create(input: CreateUserInput): Promise<PublicUser> {
      const normalized = input.email.trim().toLowerCase();
      try {
        const result = await db.query<PublicUserRow>(
          `INSERT INTO users (email, password_hash, name, role)
           VALUES ($1, $2, $3, $4)
           RETURNING id, email, name, role`,
          [normalized, input.passwordHash, input.name.trim(), input.role],
        );
        const row = result.rows[0];
        if (!row) {
          throw new Error('Failed to create user');
        }
        return {
          id: row.id,
          email: row.email,
          name: row.name,
          role: row.role,
        };
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new DuplicateEmailError();
        }
        throw err;
      }
    },

    async upsertAdmin(input: UpsertAdminInput): Promise<PublicUser> {
      const normalized = input.email.trim().toLowerCase();
      const result = await db.query<PublicUserRow>(
        `INSERT INTO users (email, password_hash, name, role)
         VALUES ($1, $2, $3, 'admin')
         ON CONFLICT (email) DO UPDATE
           SET password_hash = EXCLUDED.password_hash,
               name = EXCLUDED.name,
               role = 'admin'
         RETURNING id, email, name, role`,
        [normalized, input.passwordHash, input.name.trim()],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to upsert admin user');
      }
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        role: row.role,
      };
    },
  };
}
