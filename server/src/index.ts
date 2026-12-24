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
import { createMatchRepository } from './repositories/matchRepository.js';
import { createPredictionRepository } from './repositories/predictionRepository.js';
import { createUserRepository } from './repositories/userRepository.js';
import { scoreCompletedOverIfNeeded } from './services/predictionScorer.js';
import { createInMemoryRateLimiter } from './services/rateLimiter.js';
import { createSimulatorManager } from './services/simulatorManager.js';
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
  const chatRateLimiter = createInMemoryRateLimiter({ limit: 5, windowMs: 10_000 });
  const demoMatch = await matchRepository.ensureDemoMatch();

  let hub: ReturnType<typeof createWsHub> | undefined;
  const simulatorManager = createSimulatorManager({
    matchRepository,
    intervalMs: DEFAULT_SIMULATOR_INTERVAL_MS,
    onBall: async (ball, meta) => {
      hub?.broadcastBall(ball);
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
    },
  });

  const webDistDir = path.resolve(__dirname, '../../web/dist');
  const app = createApp({
    userRepository,
    matchRepository,
    predictionRepository,
    chatRepository,
    chatRateLimiter,
    simulatorManager,
    jwtSecret: config.jwtSecret,
    jwtExpiresIn: config.jwtExpiresIn,
    bcryptRounds: config.bcryptRounds,
    webDistDir,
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
