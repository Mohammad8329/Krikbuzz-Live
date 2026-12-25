import { createServer } from 'node:http';
import dotenv from 'dotenv';
import { Redis } from 'ioredis';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WsServerMessage } from '@krikbuzz/shared';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { seedAdmin } from './db/seedAdmin.js';
import { DEFAULT_SIMULATOR_INTERVAL_MS, DEMO_MATCH_ID } from './domain/demoMatch.js';
import { createChatRepository } from './repositories/chatRepository.js';
import { createCommentaryRepository } from './repositories/commentaryRepository.js';
import { createMatchRepository } from './repositories/matchRepository.js';
import { createMatchStatsRepository } from './repositories/matchStatsRepository.js';
import { createPredictionRepository } from './repositories/predictionRepository.js';
import { createUserRepository } from './repositories/userRepository.js';
import { createAskService } from './services/askService.js';
import { createCommentaryService } from './services/commentaryService.js';
import { createGeminiClient } from './services/geminiClient.js';
import { createLeaderElection } from './services/leaderElection.js';
import { createGeminiModerationCheck } from './services/llmModeration.js';
import { scoreCompletedOverIfNeeded } from './services/predictionScorer.js';
import { createLocalEventBus, createRedisEventBus } from './services/pubsub.js';
import {
  createInMemoryRateLimiter,
  createRedisRateLimiter,
} from './services/rateLimiter.js';
import { createSimulatorManager } from './services/simulatorManager.js';
import { buildInningsSummary } from './services/summaryService.js';
import { createWsHub } from './ws/hub.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load repo-root .env even when npm runs with cwd=server/. Existing env vars still win.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required to start the server');
  }

  const pool = createPool(config.databaseUrl, config.databaseSsl);
  const applied = await runMigrations(pool);
  if (applied.length > 0) {
    console.log(`Applied migrations: ${applied.join(', ')}`);
  }

  const userRepository = createUserRepository(pool);
  const seedResult = await seedAdmin(userRepository, config.adminSeed, config.bcryptRounds);
  if (seedResult.action === 'seeded') {
    console.log(`Seeded admin account: ${seedResult.user.email}`);
  } else {
    console.log('Admin seed skipped (ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME not set).');
  }

  const matchRepository = createMatchRepository(pool);
  const predictionRepository = createPredictionRepository(pool);
  const chatRepository = createChatRepository(pool);
  const commentaryRepository = createCommentaryRepository(pool);
  const matchStatsRepository = createMatchStatsRepository(pool);
  const demoMatch = await matchRepository.ensureDemoMatch();

  // Pub/sub & distributed rate limits via Redis when REDIS_URL is configured; local fallback otherwise.
  let rateLimitRedis: Redis | undefined;
  const eventBus = config.redisUrl
    ? createRedisEventBus(config.redisUrl)
    : createLocalEventBus();

  if (config.redisUrl) {
    rateLimitRedis = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
    rateLimitRedis.on('error', (err) => {
      console.error('Redis rate-limit client error:', err.message);
    });
    console.log(`[${config.instanceId}] Redis pub/sub and rate limits enabled.`);
  } else {
    console.log(`[${config.instanceId}] REDIS_URL not set — running with single-instance event bus.`);
  }

  const chatRateLimiter = rateLimitRedis
    ? createRedisRateLimiter(rateLimitRedis, { limit: 5, windowMs: 10_000 })
    : createInMemoryRateLimiter({ limit: 5, windowMs: 10_000 });

  const commentaryRateLimiter = rateLimitRedis
    ? createRedisRateLimiter(rateLimitRedis, { limit: config.commentaryMaxPerMin, windowMs: 60_000 })
    : createInMemoryRateLimiter({ limit: config.commentaryMaxPerMin, windowMs: 60_000 });

  const publishEvent = (event: WsServerMessage): void => {
    void eventBus.publish(event).catch((err: unknown) => {
      console.error('Failed to publish event:', err);
    });
  };

  const geminiClient = createGeminiClient(config.geminiApiKey);
  if (geminiClient.isConfigured()) {
    console.log(
      `[${config.instanceId}] Gemini AI enabled (commentary=${config.commentaryModel}, max ${config.commentaryMaxPerMin}/min; ask=${config.chatAskModel}).`,
    );
  } else {
    console.log(`[${config.instanceId}] GEMINI_API_KEY not set — using template commentary and fallback Ask router.`);
  }

  const commentaryService = createCommentaryService({
    geminiClient,
    model: config.commentaryModel,
    commentaryRepository,
    maxCallsPerMin: config.commentaryMaxPerMin,
    rateLimiter: commentaryRateLimiter,
    onCommentary: (item) => {
      publishEvent({
        type: 'commentary',
        matchId: item.matchId,
        seq: item.seq,
        text: item.text,
        isAi: item.isAi,
      });
    },
  });

  const askService = createAskService({
    geminiClient,
    model: config.chatAskModel,
    statsRepository: matchStatsRepository,
  });

  const llmModerationCheck = createGeminiModerationCheck(geminiClient, config.chatAskModel);

  let leaderElection: ReturnType<typeof createLeaderElection> | undefined;

  const simulatorManager = createSimulatorManager({
    matchRepository,
    intervalMs: DEFAULT_SIMULATOR_INTERVAL_MS,
    canAutoSimulate: () => leaderElection?.isLeader() ?? false,
    onBall: async (ball, meta) => {
      // Ball publishes first; commentary and summary run asynchronously so LLMs never block.
      publishEvent({
        type: 'ball',
        matchId: ball.matchId,
        seq: ball.seq,
        ball,
        producedAt: Date.now(),
      });
      commentaryService.enqueue(ball);

      try {
        await scoreCompletedOverIfNeeded(
          ball,
          meta,
          matchRepository,
          predictionRepository,
          (matchId, leaderboard) => {
            publishEvent({ type: 'leaderboard', matchId, leaderboard });
          },
        );
      } catch (err) {
        console.error('Prediction scoring failed:', err);
      }

      if (meta.inningsEnded) {
        void buildInningsSummary(
          ball.matchId,
          ball.cycle,
          ball.innings,
          demoMatch.teams,
          matchStatsRepository,
        )
          .then((summary) => {
            publishEvent({ type: 'summary', matchId: summary.matchId, summary });
          })
          .catch((err: unknown) => {
            console.error('Innings summary generation failed:', err);
          });
      }
    },
  });

  const webDistDir = path.resolve(__dirname, '../../web/dist');
  const app = createApp({
    userRepository,
    matchRepository,
    predictionRepository,
    chatRepository,
    chatRateLimiter,
    askService,
    simulatorManager,
    jwtSecret: config.jwtSecret,
    jwtExpiresIn: config.jwtExpiresIn,
    bcryptRounds: config.bcryptRounds,
    webDistDir,
    llmModerationCheck,
    onChat: (message) => {
      publishEvent({ type: 'chat', matchId: message.matchId, message });
    },
  });

  const server = createServer(app);
  const hub = createWsHub({
    server,
    matchRepository,
    chatRepository,
    predictionRepository,
    commentaryRepository,
  });

  // Every instance forwards all bus events to its own connected WebSocket clients.
  await eventBus.subscribe((event) => {
    switch (event.type) {
      case 'ball':
        hub.broadcastBall(event.ball, event.producedAt);
        break;
      case 'commentary':
        hub.broadcastCommentary({
          matchId: event.matchId,
          seq: event.seq,
          text: event.text,
          isAi: event.isAi,
        });
        break;
      case 'chat':
        hub.broadcastChat(event.message);
        break;
      case 'leaderboard':
        hub.broadcastLeaderboard(event.matchId, event.leaderboard);
        break;
      case 'summary':
        hub.broadcastSummary(event.summary);
        break;
    }
  });

  // When leader is paused by an admin, poll DB periodically so a resume on a follower instance takes effect.
  let resumeWatcher: ReturnType<typeof setInterval> | undefined;
  const clearResumeWatcher = (): void => {
    if (resumeWatcher) {
      clearInterval(resumeWatcher);
      resumeWatcher = undefined;
    }
  };
  const ensureResumeWatcher = (): void => {
    if (resumeWatcher) {
      return;
    }
    resumeWatcher = setInterval(() => {
      if (!leaderElection?.isLeader() || simulatorManager.isRunning(demoMatch.id)) {
        return;
      }
      void simulatorManager.resumeIfLive(demoMatch.id).catch((err: unknown) => {
        console.error('Failed to check match resume status:', err);
      });
    }, DEFAULT_SIMULATOR_INTERVAL_MS);
    resumeWatcher.unref?.();
  };

  // Postgres advisory lock ensures only one instance runs the demo simulator at a time.
  leaderElection = createLeaderElection({
    pool,
    instanceId: config.instanceId,
    onBecomeLeader: async () => {
      const resumed = await simulatorManager.resumeIfLive(demoMatch.id);
      ensureResumeWatcher();
      if (resumed) {
        console.log(
          `[${config.instanceId}] Acquired simulator leader lock — simulating "${DEMO_MATCH_ID}" every ${DEFAULT_SIMULATOR_INTERVAL_MS}ms`,
        );
      } else {
        console.log(
          `[${config.instanceId}] Acquired simulator leader lock — match "${DEMO_MATCH_ID}" is paused by admin; staying stopped until resumed.`,
        );
      }
    },
    onLoseLeader: () => {
      clearResumeWatcher();
      simulatorManager.stopAll();
      console.log(`[${config.instanceId}] Lost simulator leader lock — stopped local simulator.`);
    },
  });

  const isLeader = await leaderElection.start();
  if (!isLeader) {
    console.log(
      `[${config.instanceId}] Running as follower — waiting for leader lock and serving WS clients via pub/sub.`,
    );
  }

  server.listen(config.port, () => {
    console.log(`[${config.instanceId}] Krikbuzz Live server listening on port ${config.port}`);
  });

  const shutdown = (): void => {
    void (async () => {
      clearResumeWatcher();
      await leaderElection.stop();
      simulatorManager.stopAll();
      await eventBus.close();
      if (rateLimitRedis && rateLimitRedis.status !== 'end') {
        await rateLimitRedis.quit().catch(() => undefined);
      }
      await hub.close();
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    })();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
