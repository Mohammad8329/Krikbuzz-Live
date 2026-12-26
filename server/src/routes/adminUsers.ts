import { Router } from 'express';
import { z } from 'zod';
import type { AdminFansResponse, BanFanResponse } from '@krikbuzz/shared';
import { createRequireAuth, requireRole } from '../auth/middleware.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { asyncHandler } from './utils.js';

const banBodySchema = z.object({
  banned: z.boolean(),
});

export interface AdminUsersRouterDeps {
  jwtSecret: string;
  userRepository: UserRepository;
}

export function createAdminUsersRouter(deps: AdminUsersRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.jwtSecret);

  router.get(
    '/admin/users',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      const fans = await deps.userRepository.listFans();
      const body: AdminFansResponse = { fans };
      res.status(200).json(body);
    }),
  );

  router.patch(
    '/admin/users/:id/ban',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const parsed = banBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid ban payload',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      const userId = (req.params.id ?? '').trim();
      if (!userId) {
        res.status(400).json({ error: 'User ID is required' });
        return;
      }

      const fan = await deps.userRepository.setFanBanned(userId, parsed.data.banned);
      if (!fan) {
        res.status(404).json({ error: 'Fan not found' });
        return;
      }

      const body: BanFanResponse = { fan };
      res.status(200).json(body);
    }),
  );

  return router;
}
