import { Router } from 'express';
import { z } from 'zod';
import type { AuthResponse } from '@krikbuzz/shared';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signToken } from '../auth/token.js';
import {
  DuplicateEmailError,
  type UserRepository,
} from '../repositories/userRepository.js';
import { asyncHandler } from './utils.js';

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(1, 'Name is required').max(80),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});

export interface AuthRouterDeps {
  userRepository: UserRepository;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();

  router.post(
    '/auth/signup',
    asyncHandler(async (req, res) => {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid signup details',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.password, deps.bcryptRounds);
      try {
        // Role is always assigned on the server; any role field in the request body is ignored.
        const user = await deps.userRepository.create({
          email: parsed.data.email,
          passwordHash,
          name: parsed.data.name,
          role: 'fan',
        });

        const token = signToken(user, deps.jwtSecret, deps.jwtExpiresIn);
        const body: AuthResponse = { token, user };
        res.status(201).json(body);
      } catch (err) {
        if (err instanceof DuplicateEmailError) {
          res.status(409).json({ error: err.message });
          return;
        }
        throw err;
      }
    }),
  );

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid login details',
          details: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
        });
        return;
      }

      const stored = await deps.userRepository.findByEmail(parsed.data.email);
      if (!stored) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, stored.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      if (stored.isBanned) {
        res.status(403).json({ error: 'Your account has been banned by an admin.' });
        return;
      }

      const user = {
        id: stored.id,
        email: stored.email,
        name: stored.name,
        role: stored.role,
        isBanned: false,
      };
      const token = signToken(user, deps.jwtSecret, deps.jwtExpiresIn);
      const body: AuthResponse = { token, user };
      res.status(200).json(body);
    }),
  );

  return router;
}
