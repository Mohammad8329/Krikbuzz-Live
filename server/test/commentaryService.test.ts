import { describe, expect, it, vi } from 'vitest';
import type { BallRecord, CommentaryItem } from '@krikbuzz/shared';
import type { CommentaryRepository } from '../src/repositories/commentaryRepository.js';
import {
  createCommentaryService,
  hashBallFacts,
} from '../src/services/commentaryService.js';
import type { GeminiClient } from '../src/services/geminiClient.js';

function makeBall(overrides: Partial<BallRecord> = {}): BallRecord {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: 1,
    batter: 'R. Sharma',
    bowler: 'M. Siraj',
    runsBat: 4,
    extras: 0,
    extraType: null,
    wicket: false,
    legal: true,
    ...overrides,
  };
}

function createFakeCommentaryRepo() {
  const cache = new Map<string, string>();
  const savedBalls: CommentaryItem[] = [];
  const repo: CommentaryRepository = {
    async getCached(hash) {
      return cache.get(hash) ?? null;
    },
    async saveCached(hash, text) {
      if (!cache.has(hash)) cache.set(hash, text);
    },
    async saveBallCommentary(item) {
      savedBalls.push(item);
    },
    async getRecentForMatch(_matchId, limit = 50) {
      return savedBalls.slice(-limit);
    },
  };
  return { repo, cache, savedBalls };
}

describe('commentaryService', () => {
  it('hashes ball facts independently of seq and cycle', () => {
    const a = makeBall({ seq: 1, cycle: 1 });
    const b = makeBall({ seq: 500, cycle: 3 });
    const c = makeBall({ seq: 2, cycle: 1, runsBat: 6 });

    expect(hashBallFacts(a)).toBe(hashBallFacts(b));
    expect(hashBallFacts(a)).not.toBe(hashBallFacts(c));
  });

  it('caches genuine AI lines and reuses them on later cycles without another LLM call', async () => {
    const { repo, cache } = createFakeCommentaryRepo();
    const emitted: CommentaryItem[] = [];
    const generateText = vi.fn(async () => 'Siraj concedes a crisp boundary to Sharma.');
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateText,
    };

    const service = createCommentaryService({
      geminiClient,
      model: 'gemini-3.5-flash-lite',
      commentaryRepository: repo,
      maxCallsPerMin: 10,
      onCommentary: (item) => emitted.push(item),
    });

    const first = await service.generateForBall(makeBall({ seq: 1, cycle: 1 }));
    expect(first.isAi).toBe(true);
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(cache.size).toBe(1);

    // Same ball facts in cycle 2 -> cache hit!
    const second = await service.generateForBall(makeBall({ seq: 250, cycle: 2 }));
    expect(second.isAi).toBe(true);
    expect(second.text).toBe(first.text);
    expect(second.seq).toBe(250);
    expect(generateText).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveLength(2);
  });

  it('falls back to template (isAi=false) when API key is wrong/failing without poisoning cache', async () => {
    const { repo, cache } = createFakeCommentaryRepo();
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateText: vi.fn(async () => null),
    };

    const service = createCommentaryService({
      geminiClient,
      model: 'gemini-3.5-flash-lite',
      commentaryRepository: repo,
      maxCallsPerMin: 10,
    });

    service.enqueue(makeBall({ seq: 7, runsBat: 6 }));
    await service.waitForIdle();

    const stored = await repo.getRecentForMatch('demo');
    expect(stored).toHaveLength(1);
    expect(stored[0]?.isAi).toBe(false);
    expect(stored[0]?.text).toContain('SIX!');
    // Cache stays empty so future cycles can still get real AI once fixed.
    expect(cache.size).toBe(0);
  });

  it('enforces maxCallsPerMin and falls back once the minute quota is reached', async () => {
    const { repo } = createFakeCommentaryRepo();
    const generateText = vi.fn(async () => 'AI line.');
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateText,
    };

    const service = createCommentaryService({
      geminiClient,
      model: 'gemini-3.5-flash-lite',
      commentaryRepository: repo,
      maxCallsPerMin: 2,
    });

    const r1 = await service.generateForBall(makeBall({ seq: 1, ball: 1 }));
    const r2 = await service.generateForBall(makeBall({ seq: 2, ball: 2 }));
    const r3 = await service.generateForBall(makeBall({ seq: 3, ball: 3 }));

    expect(r1.isAi).toBe(true);
    expect(r2.isAi).toBe(true);
    expect(r3.isAi).toBe(false);
    expect(generateText).toHaveBeenCalledTimes(2);
  });
});
