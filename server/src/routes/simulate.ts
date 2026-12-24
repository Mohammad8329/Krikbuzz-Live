import { Router } from 'express';
import { z } from 'zod';
import type { SimulateResponse } from '@krikbuzz/shared';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import type { SimulatorManager } from '../services/simulatorManager.js';
import { asyncHandler } from './utils.js';

const simulateBodySchema = z.object({
  action: z.enum(['start', 'stop', 'step']),
});

export function createSimulateRouter(
  jwtSecret: string,
  simulatorManager: SimulatorManager,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtSecret);

  router.post(
    '/matches/:id/simulate',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const parsed = simulateBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid simulate action',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      const matchId = req.params.id ?? '';
      const { action } = parsed.data;

      if (action === 'start') {
        const ok = await simulatorManager.start(matchId);
        if (!ok) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }
        const body: SimulateResponse = {
          matchId,
          action,
          running: simulatorManager.isRunning(matchId),
        };
        res.status(200).json(body);
        return;
      }

      if (action === 'stop') {
        const ok = await simulatorManager.stop(matchId);
        if (!ok) {
          res.status(404).json({ error: 'Match not found' });
          return;
        }
        const body: SimulateResponse = {
          matchId,
          action,
          running: simulatorManager.isRunning(matchId),
        };
        res.status(200).json(body);
        return;
      }

      const ball = await simulatorManager.step(matchId);
      if (!ball) {
        res.status(404).json({ error: 'Match not found' });
        return;
      }
      const body: SimulateResponse = {
        matchId,
        action,
        running: simulatorManager.isRunning(matchId),
        ball,
      };
      res.status(200).json(body);
    }),
  );

  return router;
}
