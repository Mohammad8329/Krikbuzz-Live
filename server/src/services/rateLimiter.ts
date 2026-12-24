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
