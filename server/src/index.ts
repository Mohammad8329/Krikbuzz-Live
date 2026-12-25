import { createServer } from 'node:http';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { createGeminiModerationCheck } from './services/llmModeration.js';
import { scoreCompletedOverIfNeeded } from './services/predictionScorer.js';
import { createInMemoryRateLimiter } from './services/rateLimiter.js';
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
  const chatRateLimiter = createInMemoryRateLimiter({ limit: 5, windowMs: 10_000 });
  const demoMatch = await matchRepository.ensureDemoMatch();

  const geminiClient = createGeminiClient(config.geminiApiKey);
  if (geminiClient.isConfigured()) {
    console.log(
      `Gemini AI enabled (commentary=${config.commentaryModel}, max ${config.commentaryMaxPerMin}/min; ask=${config.chatAskModel}).`,
    );
  } else {
    console.log('GEMINI_API_KEY not set — using template commentary and fallback Ask router.');
  }

  let hub: ReturnType<typeof createWsHub> | undefined;

  const commentaryService = createCommentaryService({
    geminiClient,
    model: config.commentaryModel,
    commentaryRepository,
    maxCallsPerMin: config.commentaryMaxPerMin,
    onCommentary: (item) => {
      hub?.broadcastCommentary(item);
    },
  });

  const askService = createAskService({
    geminiClient,
    model: config.chatAskModel,
    statsRepository: matchStatsRepository,
  });

  const llmModerationCheck = createGeminiModerationCheck(geminiClient, config.chatAskModel);

  const simulatorManager = createSimulatorManager({
    matchRepository,
    intervalMs: DEFAULT_SIMULATOR_INTERVAL_MS,
    onBall: async (ball, meta) => {
      // Ball always goes out first; commentary and summary run asynchronously so LLMs never block.
      hub?.broadcastBall(ball);
      commentaryService.enqueue(ball);

      try {
        await scoreCompletedOverIfNeeded(
          ball,
          meta,
          matchRepository,
          predictionRepository,
          (matchId, leaderboard) => {
            hub?.broadcastLeaderboard(matchId, leaderboard);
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
            hub?.broadcastSummary(summary);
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
      hub?.broadcastChat(message);
    },
  });

  const server = createServer(app);
  hub = createWsHub({
    server,
    matchRepository,
    chatRepository,
    predictionRepository,
    commentaryRepository,
  });

  await simulatorManager.start(demoMatch.id);
  console.log(`Simulator running for match "${DEMO_MATCH_ID}" every ${DEFAULT_SIMULATOR_INTERVAL_MS}ms`);

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live server listening on port ${config.port}`);
  });

  const shutdown = (): void => {
    simulatorManager.stopAll();
    void hub?.close().finally(() => {
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
