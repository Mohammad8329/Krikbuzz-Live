import { describe, expect, it } from 'vitest';
import {
  advanceSimulation,
  createInitialSimulationState,
  type SimulationConfig,
} from '../src/domain/simulator.js';

const TEST_CONFIG: SimulationConfig = {
  matchId: 'demo',
  teams: { home: 'Alpha', away: 'Beta' },
  players: {
    home: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'H10', 'H11'],
    away: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'],
  },
  maxOvers: 1,
  maxWickets: 10,
};

describe('seeded simulator', () => {
  it('produces deterministic ball sequences for the same seed', () => {
    let s1 = createInitialSimulationState(TEST_CONFIG, 1, 0, [], 12345);
    let s2 = createInitialSimulationState(TEST_CONFIG, 1, 0, [], 12345);

    const seq1 = [];
    const seq2 = [];
    for (let i = 0; i < 10; i++) {
      const r1 = advanceSimulation(s1);
      const r2 = advanceSimulation(s2);
      seq1.push(r1.ball);
      seq2.push(r2.ball);
      s1 = r1.nextState;
      s2 = r2.nextState;
    }

    expect(seq1).toEqual(seq2);
  });

  it('handles wides and no-balls without advancing legal ball count', () => {
    let state = createInitialSimulationState(TEST_CONFIG, 1, 0, [], 1);

    const wide = advanceSimulation(state, {
      runsBat: 0,
      extras: 1,
      extraType: 'wide',
      wicket: false,
      legal: false,
    });
    expect(wide.ball.legal).toBe(false);
    expect(wide.ball.over).toBe(1);
    expect(wide.ball.ball).toBe(1);
    expect(wide.nextState.legalBallsInInnings).toBe(0);
    expect(wide.nextState.runsInInnings).toBe(1);
    expect(wide.nextState.nextSeq).toBe(2);

    const noBall = advanceSimulation(wide.nextState, {
      runsBat: 4,
      extras: 1,
      extraType: 'no_ball',
      wicket: false,
      legal: false,
    });
    expect(noBall.ball.legal).toBe(false);
    expect(noBall.ball.over).toBe(1);
    expect(noBall.ball.ball).toBe(1);
    expect(noBall.nextState.legalBallsInInnings).toBe(0);
    expect(noBall.nextState.runsInInnings).toBe(6);
    expect(noBall.nextState.nextSeq).toBe(3);

    // Next legal ball is still 1.1
    const dot = advanceSimulation(noBall.nextState, {
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    });
    expect(dot.ball.over).toBe(1);
    expect(dot.ball.ball).toBe(1);
    expect(dot.nextState.legalBallsInInnings).toBe(1);
  });

  it('handles wickets and brings in the next batter', () => {
    const state = createInitialSimulationState(TEST_CONFIG, 1, 0, [], 1);
    const wicket = advanceSimulation(state, {
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicket: true,
      legal: true,
    });

    expect(wicket.ball.batter).toBe('H1');
    expect(wicket.ball.wicket).toBe(true);
    expect(wicket.nextState.wicketsInInnings).toBe(1);
    expect(wicket.nextState.strikerIdx).toBe(2);

    const next = advanceSimulation(wicket.nextState, {
      runsBat: 1,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    });
    expect(next.ball.batter).toBe('H3');
  });

  it('rotates strike and changes bowler at over end', () => {
    let state = createInitialSimulationState(
      { ...TEST_CONFIG, maxOvers: 2 },
      1,
      0,
      [],
      1,
    );
    const firstBowler = advanceSimulation(state, {
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    }).ball.bowler;

    for (let i = 0; i < 6; i++) {
      state = advanceSimulation(state, {
        runsBat: 0,
        extras: 0,
        extraType: null,
        wicket: false,
        legal: true,
      }).nextState;
    }

    const overTwoBall = advanceSimulation(state, {
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    });
    expect(overTwoBall.ball.over).toBe(2);
    expect(overTwoBall.ball.ball).toBe(1);
    expect(overTwoBall.ball.bowler).not.toBe(firstBowler);
    // H1 and H2 swapped ends at the end of over 1
    expect(overTwoBall.ball.batter).toBe('H2');
  });

  it('ends innings 1 after maxOvers and loops into a new cycle after innings 2', () => {
    let state = createInitialSimulationState(TEST_CONFIG, 1, 0, [], 1);

    // Complete innings 1 (6 legal balls, scoring 12 runs -> target 13)
    let result = advanceSimulation(state, {
      runsBat: 2,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    });
    for (let i = 1; i < 6; i++) {
      result = advanceSimulation(result.nextState, {
        runsBat: 2,
        extras: 0,
        extraType: null,
        wicket: false,
        legal: true,
      });
    }

    expect(result.inningsEnded).toBe(true);
    expect(result.startedNewCycle).toBe(false);
    expect(result.nextState.innings).toBe(2);
    expect(result.nextState.target).toBe(13);
    expect(result.nextState.cycle).toBe(1);
    expect(result.nextState.nextSeq).toBe(7);

    // Chase target in innings 2 (6 + 6 + 1 = 13) -> should loop immediately to cycle 2
    state = result.nextState;
    for (const runsBat of [6, 6, 1]) {
      result = advanceSimulation(state, {
        runsBat,
        extras: 0,
        extraType: null,
        wicket: false,
        legal: true,
      });
      state = result.nextState;
    }

    expect(result.inningsEnded).toBe(true);
    expect(result.startedNewCycle).toBe(true);
    expect(result.nextState.cycle).toBe(2);
    expect(result.nextState.innings).toBe(1);
    expect(result.nextState.target).toBeNull();
    // seq never resets across cycles
    expect(result.nextState.nextSeq).toBe(10);
  });

  it('ends innings early on 10 wickets', () => {
    let state = createInitialSimulationState(
      { ...TEST_CONFIG, maxOvers: 20 },
      1,
      0,
      [],
      1,
    );

    let result = advanceSimulation(state, {
      runsBat: 0,
      extras: 0,
      extraType: null,
      wicket: true,
      legal: true,
    });
    for (let i = 1; i < 10; i++) {
      result = advanceSimulation(result.nextState, {
        runsBat: 0,
        extras: 0,
        extraType: null,
        wicket: true,
        legal: true,
      });
    }

    expect(result.inningsEnded).toBe(true);
    expect(result.nextState.innings).toBe(2);
    expect(result.nextState.target).toBe(1);
  });

  it('resumes state cleanly from existing cycle balls without resetting seq', () => {
    const first = advanceSimulation(
      createInitialSimulationState(TEST_CONFIG, 3, 40, [], 1),
      { runsBat: 4, extras: 0, extraType: null, wicket: false, legal: true },
    );

    const resumed = createInitialSimulationState(TEST_CONFIG, 3, 41, [first.ball], 1);
    expect(resumed.cycle).toBe(3);
    expect(resumed.nextSeq).toBe(42);
    expect(resumed.runsInInnings).toBe(4);
    expect(resumed.legalBallsInInnings).toBe(1);
  });
});
