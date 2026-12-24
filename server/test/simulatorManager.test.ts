import { describe, expect, it } from 'vitest';
import type { BallRecord, MatchStatus } from '@krikbuzz/shared';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import { createSimulatorManager } from '../src/services/simulatorManager.js';

describe('simulatorManager', () => {
  it('resyncs from Postgres and continues advancing when insertBall hits a 23505 conflict', async () => {
    const match: StoredMatch = {
      id: DEMO_MATCH_ID,
      teams: DEMO_MATCH_TEAMS,
      players: DEMO_MATCH_PLAYERS,
      status: 'live',
      cycle: 1,
    };
    const balls: BallRecord[] = [];
    let injectedConflict = false;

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
        if (!injectedConflict && ball.seq === 2) {
          injectedConflict = true;
          // Simulate another instance (rolling deploy) inserting seq 2 and 3 first.
          balls.push(
            { ...ball, seq: 2 },
            { ...ball, seq: 3 },
          );
          const err = Object.assign(new Error('duplicate key'), { code: '23505' });
          throw err;
        }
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
});
