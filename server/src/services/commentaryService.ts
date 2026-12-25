import { createHash } from 'node:crypto';
import type { BallRecord, CommentaryItem } from '@krikbuzz/shared';
import type { CommentaryRepository } from '../repositories/commentaryRepository.js';
import type { GeminiClient } from './geminiClient.js';
import { createInMemoryRateLimiter, type RateLimiter } from './rateLimiter.js';

export function hashBallFacts(ball: BallRecord): string {
  const canonical = JSON.stringify({
    over: ball.over,
    ball: ball.ball,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBat: ball.runsBat,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    legal: ball.legal,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function buildTemplateCommentary(ball: BallRecord): string {
  const prefix = `${ball.over}.${ball.ball} ${ball.bowler} to ${ball.batter}:`;
  if (ball.wicket) {
    return `${prefix} OUT! ${ball.bowler} strikes and removes ${ball.batter}.`;
  }
  if (ball.extraType === 'wide') {
    const total = ball.runsBat + ball.extras;
    return `${prefix} Wide ball, ${total} extra run${total === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'no_ball') {
    return ball.runsBat > 0
      ? `${prefix} No ball! ${ball.batter} takes ${ball.runsBat} off the bat plus 1 extra.`
      : `${prefix} No ball called, 1 extra run to the batting side.`;
  }
  if (ball.extraType === 'bye') {
    return `${prefix} ${ball.extras} bye${ball.extras === 1 ? '' : 's'} taken.`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${prefix} ${ball.extras} leg bye${ball.extras === 1 ? '' : 's'} off the pads.`;
  }
  if (ball.runsBat === 6) {
    return `${prefix} SIX! Launched over the boundary by ${ball.batter}.`;
  }
  if (ball.runsBat === 4) {
    return `${prefix} FOUR! Crisp boundary from ${ball.batter}.`;
  }
  if (ball.runsBat === 0) {
    return `${prefix} Dot ball, kept quiet by ${ball.bowler}.`;
  }
  return `${prefix} ${ball.runsBat} run${ball.runsBat === 1 ? '' : 's'} scored by ${ball.batter}.`;
}

export interface CommentaryServiceOptions {
  geminiClient: GeminiClient;
  model: string;
  commentaryRepository: CommentaryRepository;
  maxCallsPerMin?: number;
  timeoutMs?: number;
  maxQueueSize?: number;
  rateLimiter?: RateLimiter;
  onCommentary?: (item: CommentaryItem) => void;
}

export interface CommentaryService {
  enqueue(ball: BallRecord): void;
  generateForBall(ball: BallRecord): Promise<CommentaryItem>;
  waitForIdle(): Promise<void>;
}

const SYSTEM_INSTRUCTION =
  'You are a concise cricket commentator. Write exactly ONE short sentence (max 22 words) describing ONLY the ball data provided in JSON. Never invent shot types, fielding positions, weather, scores, or future predictions. Return plain text only.';

export function createCommentaryService(options: CommentaryServiceOptions): CommentaryService {
  const timeoutMs = options.timeoutMs ?? 4_000;
  const maxQueueSize = options.maxQueueSize ?? 50;
  const rateLimiter =
    options.rateLimiter ??
    createInMemoryRateLimiter({
      limit: options.maxCallsPerMin ?? 10,
      windowMs: 60_000,
    });

  const queue: BallRecord[] = [];
  let processing = false;
  let idleResolvers: Array<() => void> = [];

  async function generateForBall(ball: BallRecord): Promise<CommentaryItem> {
    const factsHash = hashBallFacts(ball);

    // 1. Reuse cached AI commentary whenever identical ball facts recur (repeating match cycles).
    try {
      const cached = await options.commentaryRepository.getCached(factsHash);
      if (cached) {
        const item: CommentaryItem = {
          matchId: ball.matchId,
          seq: ball.seq,
          text: cached,
          isAi: true,
        };
        await options.commentaryRepository.saveBallCommentary(item);
        options.onCommentary?.(item);
        return item;
      }
    } catch (err) {
      console.error('Commentary cache read failed:', err);
    }

    // 2. Try Gemini only when configured and within the per-minute quota.
    let aiText: string | null = null;
    if (options.geminiClient.isConfigured()) {
      const limit = await rateLimiter.check('gemini:commentary');
      if (limit.allowed) {
        const factsPrompt = JSON.stringify({
          over: ball.over,
          ball: ball.ball,
          batter: ball.batter,
          bowler: ball.bowler,
          runsBat: ball.runsBat,
          extras: ball.extras,
          extraType: ball.extraType,
          wicket: ball.wicket,
          legal: ball.legal,
        });
        const generated = await options.geminiClient.generateText({
          model: options.model,
          systemInstruction: SYSTEM_INSTRUCTION,
          prompt: `Describe this delivery in one short sentence: ${factsPrompt}`,
          temperature: 0.4,
          maxOutputTokens: 60,
          timeoutMs,
        });
        if (generated) {
          aiText = generated.replace(/\s+/g, ' ').trim();
        }
      }
    }

    const item: CommentaryItem = aiText
      ? { matchId: ball.matchId, seq: ball.seq, text: aiText, isAi: true }
      : {
          matchId: ball.matchId,
          seq: ball.seq,
          text: buildTemplateCommentary(ball),
          isAi: false,
        };

    try {
      // Cache only genuine AI lines so a temporary outage never poisons the cache.
      if (aiText) {
        await options.commentaryRepository.saveCached(factsHash, aiText);
      }
      await options.commentaryRepository.saveBallCommentary(item);
    } catch (err) {
      console.error('Commentary persist failed:', err);
    }

    options.onCommentary?.(item);
    return item;
  }

  function drain(): void {
    if (processing) return;
    processing = true;

    void (async () => {
      try {
        while (queue.length > 0) {
          const next = queue.shift()!;
          try {
            await generateForBall(next);
          } catch (err) {
            console.error(`Commentary worker error for seq ${next.seq}:`, err);
          }
        }
      } finally {
        processing = false;
        const resolvers = idleResolvers;
        idleResolvers = [];
        for (const resolve of resolvers) {
          resolve();
        }
      }
    })();
  }

  return {
    enqueue(ball: BallRecord): void {
      // Drop oldest queued balls if backed up so commentary never consumes unbounded memory.
      if (queue.length >= maxQueueSize) {
        queue.shift();
      }
      queue.push(ball);
      drain();
    },

    generateForBall,

    waitForIdle(): Promise<void> {
      if (!processing && queue.length === 0) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        idleResolvers.push(resolve);
      });
    },
  };
}
