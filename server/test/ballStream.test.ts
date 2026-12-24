import { describe, expect, it } from 'vitest';
import type { BallRecord } from '@krikbuzz/shared';
import {
  applyBall,
  computeReconnectDelayMs,
  createEmptyBallStreamState,
  describeBall,
  formatBallBadge,
} from '../../web/src/lib/ballStream.js';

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

describe('web ballStream helpers', () => {
  it('accepts initial seq after pruned cycles, skips duplicates, and detects gaps', () => {
    const initial = createEmptyBallStreamState();
    const first = applyBall(initial, makeBall({ seq: 241, cycle: 2 }));
    expect(first.status).toBe('applied');
    expect(first.state.lastSeq).toBe(241);

    const dup = applyBall(first.state, makeBall({ seq: 241, cycle: 2 }));
    expect(dup.status).toBe('duplicate');

    const gap = applyBall(first.state, makeBall({ seq: 243, cycle: 2 }));
    expect(gap.status).toBe('gap');

    const next = applyBall(first.state, makeBall({ seq: 242, cycle: 2 }));
    expect(next.status).toBe('applied');
    expect(next.state.cycleBalls).toHaveLength(2);
  });

  it('resets visible cycle balls when a new cycle begins while keeping seq increasing', () => {
    const s1 = applyBall(createEmptyBallStreamState(), makeBall({ seq: 10, cycle: 1 }));
    const s2 = applyBall(s1.state, makeBall({ seq: 11, cycle: 2 }));
    expect(s2.status).toBe('applied');
    expect(s2.state.currentCycle).toBe(2);
    expect(s2.state.lastSeq).toBe(11);
    expect(s2.state.cycleBalls).toHaveLength(1);
  });

  it('computes jittered exponential backoff capped at 10s + jitter', () => {
    expect(computeReconnectDelayMs(0, 0)).toBe(500);
    expect(computeReconnectDelayMs(1, 0)).toBe(1000);
    expect(computeReconnectDelayMs(2, 0)).toBe(2000);
    expect(computeReconnectDelayMs(10, 0)).toBe(10_000);
    expect(computeReconnectDelayMs(10, 1)).toBe(12_500);
  });

  it('formats badges and descriptions clearly', () => {
    expect(formatBallBadge(makeBall({ wicket: true }))).toEqual({ label: 'W', tone: 'wicket' });
    expect(formatBallBadge(makeBall({ runsBat: 6 }))).toEqual({ label: '6', tone: 'six' });
    expect(formatBallBadge(makeBall({ runsBat: 4 }))).toEqual({ label: '4', tone: 'four' });
    expect(formatBallBadge(makeBall({ extras: 1, extraType: 'wide', legal: false }))).toEqual({
      label: 'Wd',
      tone: 'extra',
    });
    expect(describeBall(makeBall({ runsBat: 4 }))).toBe('FOUR!');
    expect(describeBall(makeBall({ wicket: true }))).toBe('WICKET!');
  });
});
