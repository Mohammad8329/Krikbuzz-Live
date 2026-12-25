import { describe, expect, it, vi } from 'vitest';
import {
  createRedisRateLimiter,
  type RedisEvalClient,
} from '../src/services/rateLimiter.js';

describe('createRedisRateLimiter', () => {
  it('parses allowed and blocked responses from the atomic Lua script', async () => {
    const evalMock = vi
      .fn<RedisEvalClient['eval']>()
      .mockResolvedValueOnce([1, 4, 0])
      .mockResolvedValueOnce([0, 0, 3200]);

    const limiter = createRedisRateLimiter(
      { eval: evalMock },
      { limit: 5, windowMs: 10_000, now: () => 5_000 },
    );

    const ok = await limiter.check('chat:user-1');
    expect(ok).toEqual({ allowed: true, remaining: 4, retryAfterMs: 0 });
    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining('ZREMRANGEBYSCORE'),
      1,
      'rl:chat:user-1',
      5_000,
      10_000,
      5,
      expect.any(String),
    );

    const blocked = await limiter.check('chat:user-1');
    expect(blocked).toEqual({ allowed: false, remaining: 0, retryAfterMs: 3200 });
  });

  it('falls back to in-memory limiting when Redis throws', async () => {
    const failingClient: RedisEvalClient = {
      eval: vi.fn(async () => {
        throw new Error('Redis down');
      }),
    };
    const limiter = createRedisRateLimiter(failingClient, {
      limit: 2,
      windowMs: 10_000,
      now: () => 1_000,
    });

    expect((await limiter.check('chat:u1')).allowed).toBe(true);
    expect((await limiter.check('chat:u1')).allowed).toBe(true);
    expect((await limiter.check('chat:u1')).allowed).toBe(false);
  });
});
