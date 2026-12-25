import { Router } from 'express';
import { z } from 'zod';
import type { AskResponse } from '@krikbuzz/shared';
import { createRequireAuth } from '../auth/middleware.js';
import type { MatchRepository } from '../repositories/matchRepository.js';
import type { AskService } from '../services/askService.js';
import { asyncHandler } from './utils.js';

const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Question is too short')
    .max(200, 'Question max length is 200 characters'),
});

export interface AskRouterDeps {
  jwtSecret: string;
  matchRepository: MatchRepository;
  askService: AskService;
}

export function createAskRouter(deps: AskRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.jwtSecret);

  router.post(
    '/matches/:id/ask',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = askBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid question',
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

      const answer = await deps.askService.answerQuestion(
        match.id,
        match.cycle,
        match.teams,
        parsed.data.question,
      );
      const body: AskResponse = { answer };
      res.status(200).json(body);
    }),
  );

  return router;
}
