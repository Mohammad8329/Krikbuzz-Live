import { randomUUID } from 'node:crypto';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

export interface SlidingWindowOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

export interface RedisEvalClient {
  eval(
    script: string,
    numKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
}

export function createInMemoryRateLimiter(options: SlidingWindowOptions): RateLimiter {
  const { limit, windowMs } = options;
  const now = options.now ?? (() => Date.now());
  const hitsByKey = new Map<string, number[]>();

  return {
    async check(key: string): Promise<RateLimitResult> {
      const current = now();
      const cutoff = current - windowMs;
      const existing = hitsByKey.get(key) ?? [];
      const active = existing.filter((ts) => ts > cutoff);

      if (active.length >= limit) {
        const oldest = active[0] ?? current;
        const retryAfterMs = Math.max(0, oldest + windowMs - current);
        hitsByKey.set(key, active);
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs,
        };
      }

      active.push(current);
      hitsByKey.set(key, active);

      // Periodically drop stale keys so memory stays bounded.
      if (hitsByKey.size > 10_000) {
        for (const [k, timestamps] of hitsByKey.entries()) {
          if (timestamps.every((ts) => ts <= cutoff)) {
            hitsByKey.delete(k);
          }
        }
      }

      return {
        allowed: true,
        remaining: Math.max(0, limit - active.length),
        retryAfterMs: 0,
      };
    },
  };
}

// Atomic sliding-window rate limit using a Redis sorted set.
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window
  if oldest[2] then
    retry = math.max(0, tonumber(oldest[2]) + window - now)
  end
  return {0, 0, retry}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, limit - count - 1, 0}
`;

export function createRedisRateLimiter(
  redis: RedisEvalClient,
  options: SlidingWindowOptions,
): RateLimiter {
  const { limit, windowMs } = options;
  const now = options.now ?? (() => Date.now());
  const fallback = createInMemoryRateLimiter(options);

  return {
    async check(key: string): Promise<RateLimitResult> {
      const current = now();
      const member = `${current}:${randomUUID()}`;
      try {
        const raw = await redis.eval(
          SLIDING_WINDOW_LUA,
          1,
          `rl:${key}`,
          current,
          windowMs,
          limit,
          member,
        );
        if (!Array.isArray(raw) || raw.length < 3) {
          return fallback.check(key);
        }
        return {
          allowed: Number(raw[0]) === 1,
          remaining: Math.max(0, Number(raw[1])),
          retryAfterMs: Math.max(0, Number(raw[2])),
        };
      } catch (err) {
        console.error('Redis rate limiter failed, falling back to in-memory:', err);
        return fallback.check(key);
      }
    },
  };
}
