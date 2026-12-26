import type { AdminFanEntry, PublicUser, UserRole } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface StoredUser extends PublicUser {
  passwordHash: string;
  isBanned: boolean;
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
  findById(id: string): Promise<StoredUser | null>;
  create(input: CreateUserInput): Promise<PublicUser>;
  upsertAdmin(input: UpsertAdminInput): Promise<PublicUser>;
  listFans(): Promise<AdminFanEntry[]>;
  setFanBanned(userId: string, banned: boolean): Promise<AdminFanEntry | null>;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
  is_banned?: boolean;
}

interface PublicUserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

interface AdminFanRow {
  id: string;
  email: string;
  name: string;
  role: 'fan';
  is_banned: boolean;
  banned_at: Date | string | null;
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

function mapStoredUser(row: UserRow): StoredUser {
  const isBanned = Boolean(row.is_banned);
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role,
    isBanned,
  };
}

function mapAdminFan(row: AdminFanRow): AdminFanEntry {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: 'fan',
    isBanned: Boolean(row.is_banned),
    bannedAt:
      row.banned_at instanceof Date
        ? row.banned_at.toISOString()
        : row.banned_at
          ? String(row.banned_at)
          : null,
  };
}

export function createUserRepository(db: Queryable): UserRepository {
  return {
    async findByEmail(email: string): Promise<StoredUser | null> {
      const normalized = email.trim().toLowerCase();
      const result = await db.query<UserRow>(
        'SELECT id, email, password_hash, name, role, is_banned FROM users WHERE email = $1',
        [normalized],
      );
      const row = result.rows[0];
      return row ? mapStoredUser(row) : null;
    },

    async findById(id: string): Promise<StoredUser | null> {
      const result = await db.query<UserRow>(
        'SELECT id, email, password_hash, name, role, is_banned FROM users WHERE id = $1',
        [id],
      );
      const row = result.rows[0];
      return row ? mapStoredUser(row) : null;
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
          isBanned: false,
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
        isBanned: false,
      };
    },

    async listFans(): Promise<AdminFanEntry[]> {
      const result = await db.query<AdminFanRow>(
        `SELECT id, email, name, role, is_banned, banned_at
         FROM users
         WHERE role = 'fan'
         ORDER BY is_banned DESC, name ASC, email ASC`,
      );
      return result.rows.map(mapAdminFan);
    },

    async setFanBanned(userId: string, banned: boolean): Promise<AdminFanEntry | null> {
      const result = await db.query<AdminFanRow>(
        `UPDATE users
         SET is_banned = $2,
             banned_at = CASE WHEN $2 THEN NOW() ELSE NULL END
         WHERE id = $1 AND role = 'fan'
         RETURNING id, email, name, role, is_banned, banned_at`,
        [userId, banned],
      );
      const row = result.rows[0];
      return row ? mapAdminFan(row) : null;
    },
  };
}
