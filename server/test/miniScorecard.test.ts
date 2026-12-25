import { describe, expect, it } from 'vitest';
import type { BallRecord } from '@krikbuzz/shared';
import { computeMiniScorecard } from '../../web/src/lib/matchStats.js';

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: 1,
    batter: 'R. Sharma',
    bowler: 'M. Siraj',
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    legal: true,
    ...overrides,
  };
}

describe('computeMiniScorecard', () => {
  it('computes active batters, bowler figures, partnership, last wicket, and over total', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, batter: 'R. Sharma', runsBat: 4 }),
      makeBall({ seq: 2, batter: 'R. Sharma', runsBat: 0, wicket: true }),
      makeBall({ seq: 3, batter: 'S. Yadav', runsBat: 6 }),
      makeBall({ seq: 4, batter: 'S. Yadav', extras: 1, extraType: 'wide', legal: false }),
      makeBall({ seq: 5, batter: 'I. Kishan', runsBat: 2 }),
    ];

    const stats = computeMiniScorecard(balls, 1, 1);
    expect(stats.overRuns).toBe(13);
    expect(stats.legalBallsInOver).toBe(4);
    expect(stats.partnershipRuns).toBe(9);
    expect(stats.partnershipBalls).toBe(2);
    expect(stats.lastWicket).toEqual({ name: 'R. Sharma', runs: 4, balls: 2 });
    expect(stats.batters.map((b) => b.name)).toEqual(['S. Yadav', 'I. Kishan']);
    expect(stats.batters[1]?.onStrike).toBe(true);
    expect(stats.bowler).toMatchObject({
      name: 'M. Siraj',
      wickets: 1,
      runsConceded: 13,
      overs: '0.4',
    });
  });
});
