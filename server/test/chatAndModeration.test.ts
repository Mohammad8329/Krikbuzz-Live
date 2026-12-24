import { describe, expect, it, vi } from 'vitest';
import { moderateMessage } from '../src/services/moderation.js';
import { createInMemoryRateLimiter } from '../src/services/rateLimiter.js';

describe('chat rate limiter', () => {
  it('allows 5 messages per 10s per user, blocks the 6th, and resets after window', async () => {
    let clock = 1_000;
    const limiter = createInMemoryRateLimiter({
      limit: 5,
      windowMs: 10_000,
      now: () => clock,
    });

    for (let i = 0; i < 5; i++) {
      const res = await limiter.check('chat:user-1');
      expect(res.allowed).toBe(true);
    }

    const sixth = await limiter.check('chat:user-1');
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);

    // Different user is unaffected
    const otherUser = await limiter.check('chat:user-2');
    expect(otherUser.allowed).toBe(true);

    // Advance past 10s window
    clock += 10_001;
    const afterReset = await limiter.check('chat:user-1');
    expect(afterReset.allowed).toBe(true);
  });
});

describe('chat moderation', () => {
  it('allows clean messages and rejects abusive text via word list', async () => {
    expect(await moderateMessage('What a cover drive by Sharma!')).toEqual({
      allowed: true,
      source: 'none',
    });

    const bad = await moderateMessage('You are such an idiot bitch');
    expect(bad.allowed).toBe(false);
    expect(bad.source).toBe('wordlist');

    const leetspeak = await moderateMessage('stfu b1tch');
    expect(leetspeak.allowed).toBe(false);
    expect(leetspeak.source).toBe('wordlist');
  });

  it('skips LLM when word list rejects and falls back cleanly when LLM errors', async () => {
    const llmCheck = vi.fn(async () => ({ allowed: false, reason: 'Toxic' }));

    const blocked = await moderateMessage('what the fuck', llmCheck);
    expect(blocked.allowed).toBe(false);
    expect(llmCheck).not.toHaveBeenCalled();

    const failingLlm = vi.fn(async () => {
      throw new Error('timeout');
    });
    const fallback = await moderateMessage('Great bowling spell!', failingLlm);
    expect(fallback.allowed).toBe(true);
    expect(failingLlm).toHaveBeenCalledOnce();
  });
});
