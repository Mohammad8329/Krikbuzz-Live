import { Router } from 'express';
import { z } from 'zod';
import type { BallsResponse, MatchesResponse, MatchSummary } from '@krikbuzz/shared';
import { computeScoreboard } from '../domain/scoring.js';
import type { MatchRepository } from '../repositories/matchRepository.js';
import { asyncHandler } from './utils.js';

const sinceSchema = z.coerce.number().int().min(0).default(0);

export function createMatchesRouter(matchRepository: MatchRepository): Router {
  const router = Router();

  router.get(
    '/matches',
    asyncHandler(async (_req, res) => {
      const storedMatches = await matchRepository.listMatches();
      const matches: MatchSummary[] = await Promise.all(
        storedMatches.map(async (match) => {
          const [lastSeq, cycleBalls] = await Promise.all([
            matchRepository.getLastSeq(match.id),
            matchRepository.getBallsForCycle(match.id, match.cycle),
          ]);
          return {
            id: match.id,
            teams: match.teams,
            players: match.players,
            status: match.status,
            cycle: match.cycle,
            lastSeq,
            scoreboard: computeScoreboard(cycleBalls, match.teams, match.cycle),
          };
        }),
      );

      const body: MatchesResponse = { matches };
      res.status(200).json(body);
    }),
  );

  router.get(
    '/matches/:id/balls',
    asyncHandler(async (req, res) => {
      const matchId = req.params.id ?? '';
      const match = await matchRepository.findMatchById(matchId);
      if (!match) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }

      const parsedSince = sinceSchema.safeParse(req.query.since);
      if (!parsedSince.success) {
        res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer' });
        return;
      }

      const balls = await matchRepository.getBallsSince(match.id, parsedSince.data);
      const body: BallsResponse = { balls };
      res.status(200).json(body);
    }),
  );

  return router;
}
