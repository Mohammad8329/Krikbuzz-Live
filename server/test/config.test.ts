import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('loads valid test configuration without DATABASE_URL', () => {
    const cfg = loadConfig({
      NODE_ENV: 'test',
      JWT_SECRET: '0123456789abcdef',
      ADMIN_EMAIL: '',
      ADMIN_PASSWORD: '',
      ADMIN_NAME: '',
    });

    expect(cfg.nodeEnv).toBe('test');
    expect(cfg.port).toBe(3000);
    expect(cfg.adminSeed).toBeUndefined();
    expect(cfg.databaseSsl).toBe(false);
  });

  it('requires DATABASE_URL outside test mode', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'development',
        JWT_SECRET: '0123456789abcdef',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('requires at least 32-char JWT_SECRET in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://localhost/db',
        JWT_SECRET: '0123456789abcdef',
      }),
    ).toThrow(/32 characters/);
  });

  it('rejects partial admin seed fields', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'test',
        JWT_SECRET: '0123456789abcdef',
        ADMIN_EMAIL: 'admin@example.com',
      }),
    ).toThrow(/ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_NAME/);
  });

  it('parses full admin seed and SSL flag', () => {
    const cfg = loadConfig({
      NODE_ENV: 'production',
      PORT: '4000',
      DATABASE_URL: 'postgres://localhost/db',
      DATABASE_SSL: 'true',
      JWT_SECRET: 'abcdefghijklmnopqrstuvwxyz123456',
      ADMIN_EMAIL: 'ADMIN@example.com',
      ADMIN_PASSWORD: 'StrongPassword123!',
      ADMIN_NAME: 'Admin User',
    });

    expect(cfg.port).toBe(4000);
    expect(cfg.databaseSsl).toBe(true);
    expect(cfg.adminSeed).toEqual({
      email: 'admin@example.com',
      password: 'StrongPassword123!',
      name: 'Admin User',
    });
  });
});
