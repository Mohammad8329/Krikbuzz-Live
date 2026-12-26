import { Router } from 'express';
import { z } from 'zod';
import {
  computeScoreboard,
  hasOverStarted,
  type LeaderboardResponse,
  type PredictionResponse,
} from '@krikbuzz/shared';
import { createRequireAuth } from '../auth/middleware.js';
import type { MatchRepository } from '../repositories/matchRepository.js';
import {
  DuplicatePredictionError,
  type PredictionRepository,
} from '../repositories/predictionRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { asyncHandler } from './utils.js';

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export interface PredictionsRouterDeps {
  jwtSecret: string;
  matchRepository: MatchRepository;
  predictionRepository: PredictionRepository;
  userRepository?: UserRepository;
}

export function createPredictionsRouter(deps: PredictionsRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.jwtSecret);

  router.post(
    '/matches/:id/predictions',
    requireAuth,
    asyncHandler(async (req, res) => {
      if (req.user!.role === 'admin') {
        res.status(403).json({ error: 'Admins cannot make predictions' });
        return;
      }

      if (deps.userRepository) {
        const storedUser = await deps.userRepository.findById(req.user!.id);
        if (storedUser?.isBanned) {
          res.status(403).json({ error: 'Your account has been banned by an admin.' });
          return;
        }
      }

      const parsed = predictionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid prediction payload',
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

      const cycleBalls = await deps.matchRepository.getBallsForCycle(match.id, match.cycle);
      const scoreboard = computeScoreboard(cycleBalls, match.teams, match.cycle);

      if (hasOverStarted(cycleBalls, parsed.data.innings, parsed.data.over, scoreboard.currentInnings)) {
        res.status(409).json({
          error: `Innings ${parsed.data.innings} over ${parsed.data.over} has already started`,
        });
        return;
      }

      try {
        const prediction = await deps.predictionRepository.create({
          userId: req.user!.id,
          matchId: match.id,
          cycle: match.cycle,
          innings: parsed.data.innings,
          over: parsed.data.over,
          bucket: parsed.data.bucket,
        });
        const body: PredictionResponse = { prediction };
        res.status(201).json(body);
      } catch (err) {
        if (err instanceof DuplicatePredictionError) {
          res.status(409).json({ error: err.message });
          return;
        }
        throw err;
      }
    }),
  );

  router.get(
    '/matches/:id/leaderboard',
    asyncHandler(async (req, res) => {
      const matchId = req.params.id ?? '';
      const match = await deps.matchRepository.findMatchById(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const leaderboard = await deps.predictionRepository.getLeaderboard(match.id);
      const body: LeaderboardResponse = { leaderboard };
      res.status(200).json(body);
    }),
  );

  return router;
}
