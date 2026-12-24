import { describe, expect, it } from 'vitest';
import {
  getNextOpenOver,
  hasOverStarted,
  runsToBucket,
  scorePrediction,
  type BallRecord,
} from '@krikbuzz/shared';

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: 1,
    batter: 'A',
    bowler: 'B',
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    legal: true,
    ...overrides,
  };
}

describe('prediction pure rules', () => {
  it('maps runs to the right bucket boundaries', () => {
    expect(runsToBucket(0)).toBe('0-5');
    expect(runsToBucket(5)).toBe('0-5');
    expect(runsToBucket(6)).toBe('6-10');
    expect(runsToBucket(10)).toBe('6-10');
    expect(runsToBucket(11)).toBe('11+');
    expect(runsToBucket(24)).toBe('11+');
  });

  it('scores exact = 10, adjacent = 3, otherwise 0', () => {
    expect(scorePrediction('0-5', 3)).toEqual({ actualBucket: '0-5', points: 10 });
    expect(scorePrediction('0-5', 8)).toEqual({ actualBucket: '6-10', points: 3 });
    expect(scorePrediction('0-5', 14)).toEqual({ actualBucket: '11+', points: 0 });

    expect(scorePrediction('6-10', 2)).toEqual({ actualBucket: '0-5', points: 3 });
    expect(scorePrediction('6-10', 10)).toEqual({ actualBucket: '6-10', points: 10 });
    expect(scorePrediction('6-10', 11)).toEqual({ actualBucket: '11+', points: 3 });

    expect(scorePrediction('11+', 0)).toEqual({ actualBucket: '0-5', points: 0 });
    expect(scorePrediction('11+', 7)).toEqual({ actualBucket: '6-10', points: 3 });
    expect(scorePrediction('11+', 16)).toEqual({ actualBucket: '11+', points: 10 });
  });

  it('locks started overs consistently with getNextOpenOver', () => {
    // Before first ball
    expect(hasOverStarted([], 1, 1, 1)).toBe(false);
    expect(hasOverStarted([], 1, 2, 1)).toBe(false);
    expect(getNextOpenOver([], 1)).toEqual({ innings: 1, over: 1 });

    // After a wide on over 1 ball 1 (even with 0 legal balls)
    const afterWide = [makeBall({ seq: 1, over: 1, ball: 1, extras: 1, extraType: 'wide', legal: false })];
    expect(hasOverStarted(afterWide, 1, 1, 1)).toBe(true);
    expect(hasOverStarted(afterWide, 1, 2, 1)).toBe(false);
    expect(getNextOpenOver(afterWide, 1)).toEqual({ innings: 1, over: 2 });

    // After 6 legal balls completing over 1
    const afterOver1 = Array.from({ length: 6 }, (_, i) =>
      makeBall({ seq: i + 1, over: 1, ball: i + 1, legal: true }),
    );
    expect(hasOverStarted(afterOver1, 1, 2, 1)).toBe(true);
    expect(hasOverStarted(afterOver1, 1, 3, 1)).toBe(false);
    expect(getNextOpenOver(afterOver1, 1)).toEqual({ innings: 1, over: 3 });

    // Innings 1 is always locked once in innings 2
    expect(hasOverStarted([], 1, 20, 2)).toBe(true);
    expect(hasOverStarted([], 2, 1, 2)).toBe(false);
  });

  it('moves next open over to innings 2 after over 20 and returns null at match end', () => {
    const endOfInnings1 = [makeBall({ innings: 1, over: 20, ball: 6, legal: true })];
    expect(getNextOpenOver(endOfInnings1, 1)).toEqual({ innings: 2, over: 1 });

    const endOfInnings2 = [makeBall({ innings: 2, over: 20, ball: 6, legal: true })];
    expect(getNextOpenOver(endOfInnings2, 2)).toBeNull();
  });
});
