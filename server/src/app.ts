import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler, type Express } from 'express';
import type { ChatMessage } from '@krikbuzz/shared';
import type { ChatRepository } from './repositories/chatRepository.js';
import type { MatchRepository } from './repositories/matchRepository.js';
import type { PredictionRepository } from './repositories/predictionRepository.js';
import type { UserRepository } from './repositories/userRepository.js';
import { createAdminUsersRouter } from './routes/adminUsers.js';
import { createAskRouter } from './routes/ask.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createHealthRouter } from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createPredictionsRouter } from './routes/predictions.js';
import { createSimulateRouter } from './routes/simulate.js';
import type { AskService } from './services/askService.js';
import type { LlmModerationCheck } from './services/moderation.js';
import type { RateLimiter } from './services/rateLimiter.js';
import type { SimulatorManager } from './services/simulatorManager.js';

export interface AppDependencies {
  userRepository: UserRepository;
  matchRepository: MatchRepository;
  predictionRepository: PredictionRepository;
  chatRepository: ChatRepository;
  chatRateLimiter: RateLimiter;
  askService: AskService;
  simulatorManager: SimulatorManager;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
  webDistDir?: string;
  llmModerationCheck?: LlmModerationCheck;
  onChat?: (message: ChatMessage) => void;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', createHealthRouter());
  app.use(
    '/api',
    createAuthRouter({
      userRepository: deps.userRepository,
      jwtSecret: deps.jwtSecret,
      jwtExpiresIn: deps.jwtExpiresIn,
      bcryptRounds: deps.bcryptRounds,
    }),
  );
  app.use('/api', createMatchesRouter(deps.matchRepository));
  app.use(
    '/api',
    createPredictionsRouter({
      jwtSecret: deps.jwtSecret,
      matchRepository: deps.matchRepository,
      predictionRepository: deps.predictionRepository,
      userRepository: deps.userRepository,
    }),
  );
  app.use(
    '/api',
    createChatRouter({
      jwtSecret: deps.jwtSecret,
      matchRepository: deps.matchRepository,
      chatRepository: deps.chatRepository,
      rateLimiter: deps.chatRateLimiter,
      userRepository: deps.userRepository,
      llmModerationCheck: deps.llmModerationCheck,
      onChat: deps.onChat,
    }),
  );
  app.use(
    '/api',
    createAdminUsersRouter({
      jwtSecret: deps.jwtSecret,
      userRepository: deps.userRepository,
    }),
  );
  app.use(
    '/api',
    createAskRouter({
      jwtSecret: deps.jwtSecret,
      matchRepository: deps.matchRepository,
      askService: deps.askService,
    }),
  );
  app.use('/api', createSimulateRouter(deps.jwtSecret, deps.simulatorManager));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (deps.webDistDir && existsSync(deps.webDistDir)) {
    const indexHtml = path.join(deps.webDistDir, 'index.html');
    app.use(express.static(deps.webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  }

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: unknown }).type === 'entity.parse.failed'
    ) {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }

    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  };

  app.use(errorHandler);
  return app;
}
