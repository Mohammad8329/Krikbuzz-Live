import { describe, expect, it } from 'vitest';
import type { BallRecord, MatchStatus } from '@krikbuzz/shared';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import { createSimulatorManager } from '../src/services/simulatorManager.js';

function createFakeRepo(initialStatus: MatchStatus = 'live') {
  const match: StoredMatch = {
    id: DEMO_MATCH_ID,
    teams: DEMO_MATCH_TEAMS,
    players: DEMO_MATCH_PLAYERS,
    status: initialStatus,
    cycle: 1,
  };
  const balls: BallRecord[] = [];
  const repo: MatchRepository = {
    async ensureDemoMatch() {
      return match;
    },
    async listMatches() {
      return [match];
    },
    async findMatchById(id: string) {
      return id === DEMO_MATCH_ID ? match : null;
    },
    async getLastSeq() {
      return balls.reduce((max, b) => (b.seq > max ? b.seq : max), 0);
    },
    async getBallsSince(_matchId, since) {
      return balls.filter((b) => b.seq > since).sort((a, b) => a.seq - b.seq);
    },
    async getBallsForCycle(_matchId, cycle) {
      return balls.filter((b) => b.cycle === cycle).sort((a, b) => a.seq - b.seq);
    },
    async insertBall(ball: BallRecord) {
      balls.push(ball);
      return ball;
    },
    async updateMatchState(_matchId, cycle: number, status: MatchStatus) {
      match.cycle = cycle;
      match.status = status;
    },
    async pruneOldCycles() {
      return 0;
    },
  };
  return { repo, match, balls };
}

describe('simulatorManager', () => {
  it('resyncs from Postgres and continues advancing when insertBall hits a 23505 conflict', async () => {
    const { repo, balls } = createFakeRepo('live');
    let injectedConflict = false;
    const origInsert = repo.insertBall.bind(repo);
    repo.insertBall = async (ball: BallRecord) => {
      if (!injectedConflict && ball.seq === 2) {
        injectedConflict = true;
        balls.push({ ...ball, seq: 2 }, { ...ball, seq: 3 });
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
      return origInsert(ball);
    };

    const manager = createSimulatorManager({
      matchRepository: repo,
      intervalMs: 60_000,
      seed: 1,
    });

    const first = await manager.step(DEMO_MATCH_ID);
    expect(first?.seq).toBe(1);

    const recovered = await manager.step(DEMO_MATCH_ID);
    expect(recovered?.seq).toBe(4);

    const next = await manager.step(DEMO_MATCH_ID);
    expect(next?.seq).toBe(5);
  });

  it('keeps match paused across restarts (resumeIfLive) and manual steps until admin starts', async () => {
    const { repo, match } = createFakeRepo('live');
    const manager1 = createSimulatorManager({
      matchRepository: repo,
      intervalMs: 60_000,
      seed: 1,
    });

    await manager1.start(DEMO_MATCH_ID);
    expect(manager1.isRunning(DEMO_MATCH_ID)).toBe(true);
    expect(match.status).toBe('live');

    // Admin stops the match -> persists status='paused'
    await manager1.stop(DEMO_MATCH_ID);
    expect(manager1.isRunning(DEMO_MATCH_ID)).toBe(false);
    expect(match.status).toBe('paused');

    // Simulate server restart / leader failover with a brand new simulatorManager instance
    const manager2 = createSimulatorManager({
      matchRepository: repo,
      intervalMs: 60_000,
      seed: 1,
    });
    const resumedWhilePaused = await manager2.resumeIfLive(DEMO_MATCH_ID);
    expect(resumedWhilePaused).toBe(false);
    expect(manager2.isRunning(DEMO_MATCH_ID)).toBe(false);
    expect(match.status).toBe('paused');

    // Admin manual step still works and keeps status='paused'
    const stepped = await manager2.step(DEMO_MATCH_ID);
    expect(stepped?.seq).toBe(1);
    expect(match.status).toBe('paused');
    expect(manager2.isRunning(DEMO_MATCH_ID)).toBe(false);

    // Admin explicitly resumes -> starts timer and persists status='live'
    await manager2.start(DEMO_MATCH_ID);
    expect(manager2.isRunning(DEMO_MATCH_ID)).toBe(true);
    expect(match.status).toBe('live');

    // Restart while live -> resumes automatically
    const manager3 = createSimulatorManager({
      matchRepository: repo,
      intervalMs: 60_000,
      seed: 1,
    });
    expect(await manager3.resumeIfLive(DEMO_MATCH_ID)).toBe(true);
    expect(manager3.isRunning(DEMO_MATCH_ID)).toBe(true);

    manager1.stopAll();
    manager2.stopAll();
    manager3.stopAll();
  });

  it('halts local timer on next tick if another instance set match status to paused', async () => {
    const { repo, match, balls } = createFakeRepo('live');
    const manager = createSimulatorManager({
      matchRepository: repo,
      intervalMs: 25,
      seed: 1,
    });

    await manager.start(DEMO_MATCH_ID);
    expect(manager.isRunning(DEMO_MATCH_ID)).toBe(true);

    // Simulate another instance pausing the match directly in Postgres
    match.status = 'paused';
    await new Promise((resolve) => setTimeout(resolve, 90));

    expect(manager.isRunning(DEMO_MATCH_ID)).toBe(false);
    expect(balls).toHaveLength(0);
    manager.stopAll();
  });
});
