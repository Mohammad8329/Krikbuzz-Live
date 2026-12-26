import { Router } from 'express';
import { z } from 'zod';
import type { ChatMessage, ChatResponse } from '@krikbuzz/shared';
import { createRequireAuth } from '../auth/middleware.js';
import type { ChatRepository } from '../repositories/chatRepository.js';
import type { MatchRepository } from '../repositories/matchRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { moderateMessage, type LlmModerationCheck } from '../services/moderation.js';
import type { RateLimiter } from '../services/rateLimiter.js';
import { asyncHandler } from './utils.js';

const chatBodySchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(4096, 'Message max length is 4096 characters'),
});

export interface ChatRouterDeps {
  jwtSecret: string;
  matchRepository: MatchRepository;
  chatRepository: ChatRepository;
  rateLimiter: RateLimiter;
  userRepository?: UserRepository;
  llmModerationCheck?: LlmModerationCheck;
  onChat?: (message: ChatMessage) => void;
}

export function createChatRouter(deps: ChatRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.jwtSecret);

  router.post(
    '/matches/:id/chat',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (deps.userRepository) {
        const storedUser = await deps.userRepository.findById(req.user!.id);
        if (storedUser?.isBanned) {
          res.status(403).json({ error: 'Your account has been banned by an admin.' });
          return;
        }
      }

      const parsed = chatBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid chat message',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      const matchId = req.params.id ?? '';
      const match = await deps.matchRepository.findMatchById(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const limit = await deps.rateLimiter.check(`chat:${req.user!.id}`);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
        res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds',
          retryAfterMs: limit.retryAfterMs,
        });
        return;
      }

      const moderation = await moderateMessage(parsed.data.text, deps.llmModerationCheck);
      if (!moderation.allowed) {
        res.status(422).json({
          error: moderation.reason ?? 'Message rejected by moderation',
        });
        return;
      }

      const message = await deps.chatRepository.create({
        matchId: match.id,
        userId: req.user!.id,
        userName: req.user!.name,
        text: parsed.data.text,
      });

      deps.onChat?.(message);

      const body: ChatResponse = { message };
      res.status(201).json(body);
    }),
  );

  return router;
}
