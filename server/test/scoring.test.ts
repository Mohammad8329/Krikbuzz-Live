import { describe, expect, it } from 'vitest';
import type { BallRecord, MatchTeams } from '@krikbuzz/shared';
import {
  calculateRunRate,
  computeInningsScore,
  computeScoreboard,
  formatOvers,
  isInningsComplete,
} from '../src/domain/scoring.js';

const TEAMS: MatchTeams = { home: 'Team A', away: 'Team B' };

function makeBall(overrides: Partial<BallRecord>): BallRecord {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: 1,
    batter: 'Batter 1',
    bowler: 'Bowler 1',
    runsBat: 0,
    extras: 0,
    extraType: null,
    wicket: false,
    legal: true,
    ...overrides,
  };
}

describe('scoring pure functions', () => {
  it('formats overs counting legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(13)).toBe('2.1');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('calculates run rate safely', () => {
    expect(calculateRunRate(10, 0)).toBe(0);
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(15, 9)).toBe(10);
    expect(calculateRunRate(7, 4)).toBe(10.5);
  });

  it('counts wides and no-balls as runs but not legal balls', () => {
    const balls: BallRecord[] = [
      makeBall({ seq: 1, runsBat: 4 }),
      makeBall({ seq: 2, extras: 1, extraType: 'wide', legal: false }),
      makeBall({ seq: 3, runsBat: 2, extras: 1, extraType: 'no_ball', legal: false }),
      makeBall({ seq: 4, extras: 2, extraType: 'leg_bye', legal: true }),
      makeBall({ seq: 5, wicket: true, legal: true }),
    ];

    const score = computeInningsScore(balls, 1, TEAMS.home, TEAMS.away);
    expect(score).toEqual({
      innings: 1,
      battingTeam: 'Team A',
      bowlingTeam: 'Team B',
      runs: 10,
      wickets: 1,
      legalBalls: 3,
      overs: '0.3',
      runRate: 20,
    });
  });

  it('computes scoreboard for the active cycle only and sets target in innings 2', () => {
    const balls: BallRecord[] = [
      // Previous cycle ball should be ignored
      makeBall({ seq: 1, cycle: 1, innings: 1, runsBat: 6 }),
      // Active cycle innings 1
      makeBall({ seq: 2, cycle: 2, innings: 1, runsBat: 4 }),
      makeBall({ seq: 3, cycle: 2, innings: 1, runsBat: 6 }),
      // Active cycle innings 2
      makeBall({ seq: 4, cycle: 2, innings: 2, runsBat: 2 }),
    ];

    const board = computeScoreboard(balls, TEAMS, 2);
    expect(board.cycle).toBe(2);
    expect(board.currentInnings).toBe(2);
    expect(board.target).toBe(11);
    expect(board.innings).toHaveLength(2);
    expect(board.innings[0].runs).toBe(10);
    expect(board.innings[1]?.runs).toBe(2);
  });

  it('detects innings completion by overs, wickets, and target', () => {
    expect(isInningsComplete({ runs: 150, wickets: 3, legalBalls: 120 })).toBe(true);
    expect(isInningsComplete({ runs: 90, wickets: 10, legalBalls: 80 })).toBe(true);
    expect(isInningsComplete({ runs: 120, wickets: 4, legalBalls: 95 }, 120)).toBe(true);
    expect(isInningsComplete({ runs: 119, wickets: 4, legalBalls: 95 }, 120)).toBe(false);
  });
});
