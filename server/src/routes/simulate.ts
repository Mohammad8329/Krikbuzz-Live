import { Router } from 'express';
import { z } from 'zod';
import { createRequireAuth, requireRole } from '../auth/middleware.js';

const simulateBodySchema = z.object({
  action: z.enum(['start', 'stop', 'step']),
});

export function createSimulateRouter(jwtSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtSecret);

  router.post(
    '/matches/:id/simulate',
    requireAuth,
    requireRole('admin'),
    (req, res) => {
      const parsed = simulateBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid simulate action',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      res.status(501).json({
        error: 'Simulator is not implemented yet (scheduled for Phase 2)',
        matchId: req.params.id,
        action: parsed.data.action,
      });
    },
  );

  return router;
}
