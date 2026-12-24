import type { BallRecord, ExtraType, MatchPlayers, MatchTeams } from '@krikbuzz/shared';
import {
  BALLS_PER_OVER,
  MAX_OVERS_T20,
  MAX_WICKETS,
  computeInningsScore,
  isInningsComplete,
} from './scoring.js';

export interface SimulationConfig {
  matchId: string;
  teams: MatchTeams;
  players: MatchPlayers;
  maxOvers?: number;
  maxWickets?: number;
}

export interface SimulationState {
  matchId: string;
  teams: MatchTeams;
  players: MatchPlayers;
  maxOvers: number;
  maxWickets: number;
  cycle: number;
  innings: 1 | 2;
  legalBallsInInnings: number;
  runsInInnings: number;
  wicketsInInnings: number;
  target: number | null;
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
  bowlerOffset: number;
  nextSeq: number;
  rngState: number;
}

export interface SimulationStepResult {
  ball: BallRecord;
  nextState: SimulationState;
  inningsEnded: boolean;
  startedNewCycle: boolean;
}

/** Deterministic Mulberry32 PRNG returning a float in [0, 1) and the next uint32 seed. */
export function nextRandom(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

function getBattingLineup(state: Pick<SimulationState, 'players' | 'innings'>): string[] {
  return state.innings === 1 ? state.players.home : state.players.away;
}

function getBowlingLineup(state: Pick<SimulationState, 'players' | 'innings'>): string[] {
  return state.innings === 1 ? state.players.away : state.players.home;
}

function getBowlerName(state: Pick<SimulationState, 'players' | 'innings' | 'bowlerOffset'>): string {
  const bowlers = getBowlingLineup(state);
  const count = bowlers.length;
  // Rotate through the last 5 players (bowlers), falling back if a test lineup is smaller.
  const poolSize = Math.min(5, count);
  const startIdx = count - poolSize;
  const idx = startIdx + (state.bowlerOffset % poolSize);
  return bowlers[idx] ?? bowlers[0] ?? 'Bowler';
}

function getBatterName(lineup: string[], idx: number): string {
  return lineup[Math.min(idx, lineup.length - 1)] ?? lineup[0] ?? 'Batter';
}

interface DeliveryOutcome {
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  legal: boolean;
}

function rollDeliveryOutcome(rngState: number): { outcome: DeliveryOutcome; nextRngState: number } {
  const first = nextRandom(rngState);
  const r = first.value;

  if (r < 0.06) {
    return {
      outcome: { runsBat: 0, extras: 1, extraType: 'wide', wicket: false, legal: false },
      nextRngState: first.nextState,
    };
  }
  if (r < 0.09) {
    const second = nextRandom(first.nextState);
    const runsBat = second.value < 0.2 ? 4 : second.value < 0.5 ? 1 : 0;
    return {
      outcome: { runsBat, extras: 1, extraType: 'no_ball', wicket: false, legal: false },
      nextRngState: second.nextState,
    };
  }
  if (r < 0.11) {
    const second = nextRandom(first.nextState);
    return {
      outcome: {
        runsBat: 0,
        extras: second.value < 0.7 ? 1 : 2,
        extraType: second.value < 0.5 ? 'bye' : 'leg_bye',
        wicket: false,
        legal: true,
      },
      nextRngState: second.nextState,
    };
  }
  if (r < 0.16) {
    return {
      outcome: { runsBat: 0, extras: 0, extraType: null, wicket: true, legal: true },
      nextRngState: first.nextState,
    };
  }

  // Normal legal scoring ball
  const second = nextRandom(first.nextState);
  const s = second.value;
  let runsBat = 0;
  if (s < 0.28) runsBat = 0;
  else if (s < 0.58) runsBat = 1;
  else if (s < 0.68) runsBat = 2;
  else if (s < 0.7) runsBat = 3;
  else if (s < 0.86) runsBat = 4;
  else runsBat = 6;

  return {
    outcome: { runsBat, extras: 0, extraType: null, wicket: false, legal: true },
    nextRngState: second.nextState,
  };
}

export function createInitialSimulationState(
  config: SimulationConfig,
  cycle: number,
  lastSeq: number,
  currentCycleBalls: readonly BallRecord[] = [],
  seed: number = 20261224,
): SimulationState {
  const maxOvers = config.maxOvers ?? MAX_OVERS_T20;
  const maxWickets = config.maxWickets ?? MAX_WICKETS;

  const base: SimulationState = {
    matchId: config.matchId,
    teams: config.teams,
    players: config.players,
    maxOvers,
    maxWickets,
    cycle,
    innings: 1,
    legalBallsInInnings: 0,
    runsInInnings: 0,
    wicketsInInnings: 0,
    target: null,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerOffset: 0,
    nextSeq: lastSeq + 1,
    rngState: (seed ^ (lastSeq * 2654435761)) | 0,
  };

  const cycleBalls = currentCycleBalls.filter((b) => b.cycle === cycle);
  if (cycleBalls.length === 0) {
    return base;
  }

  const innings1Score = computeInningsScore(cycleBalls, 1, config.teams.home, config.teams.away);
  const hasInnings2 = cycleBalls.some((b) => b.innings === 2);

  if (!hasInnings2) {
    if (isInningsComplete(innings1Score, null, maxOvers, maxWickets)) {
      return {
        ...base,
        innings: 2,
        target: innings1Score.runs + 1,
      };
    }

    const wickets = innings1Score.wickets;
    return {
      ...base,
      innings: 1,
      legalBallsInInnings: innings1Score.legalBalls,
      runsInInnings: innings1Score.runs,
      wicketsInInnings: wickets,
      strikerIdx: Math.min(wickets, config.players.home.length - 1),
      nonStrikerIdx: Math.min(wickets + 1, config.players.home.length - 1),
      nextBatterIdx: Math.min(wickets + 2, config.players.home.length),
      bowlerOffset: Math.floor(innings1Score.legalBalls / BALLS_PER_OVER),
    };
  }

  const innings2Score = computeInningsScore(cycleBalls, 2, config.teams.away, config.teams.home);
  const target = innings1Score.runs + 1;
  if (isInningsComplete(innings2Score, target, maxOvers, maxWickets)) {
    return {
      ...base,
      cycle: cycle + 1,
      innings: 1,
      target: null,
    };
  }

  const wickets = innings2Score.wickets;
  return {
    ...base,
    innings: 2,
    legalBallsInInnings: innings2Score.legalBalls,
    runsInInnings: innings2Score.runs,
    wicketsInInnings: wickets,
    target,
    strikerIdx: Math.min(wickets, config.players.away.length - 1),
    nonStrikerIdx: Math.min(wickets + 1, config.players.away.length - 1),
    nextBatterIdx: Math.min(wickets + 2, config.players.away.length),
    bowlerOffset: Math.floor(innings2Score.legalBalls / BALLS_PER_OVER),
  };
}

export function advanceSimulation(
  state: SimulationState,
  forcedOutcome?: DeliveryOutcome,
): SimulationStepResult {
  const { outcome, nextRngState } = forcedOutcome
    ? { outcome: forcedOutcome, nextRngState: state.rngState }
    : rollDeliveryOutcome(state.rngState);

  const battingLineup = getBattingLineup(state);
  const over = Math.floor(state.legalBallsInInnings / BALLS_PER_OVER) + 1;
  const ballInOver = (state.legalBallsInInnings % BALLS_PER_OVER) + 1;

  const ball: BallRecord = {
    matchId: state.matchId,
    seq: state.nextSeq,
    cycle: state.cycle,
    innings: state.innings,
    over,
    ball: ballInOver,
    batter: getBatterName(battingLineup, state.strikerIdx),
    bowler: getBowlerName(state),
    runsBat: outcome.runsBat,
    extras: outcome.extras,
    extraType: outcome.extraType,
    wicket: outcome.wicket,
    legal: outcome.legal,
  };

  const runsInInnings = state.runsInInnings + outcome.runsBat + outcome.extras;
  const wicketsInInnings = state.wicketsInInnings + (outcome.wicket ? 1 : 0);
  const legalBallsInInnings = state.legalBallsInInnings + (outcome.legal ? 1 : 0);

  let strikerIdx = state.strikerIdx;
  let nonStrikerIdx = state.nonStrikerIdx;
  let nextBatterIdx = state.nextBatterIdx;
  let bowlerOffset = state.bowlerOffset;

  if (outcome.wicket && nextBatterIdx < battingLineup.length) {
    strikerIdx = nextBatterIdx;
    nextBatterIdx += 1;
  } else if ((outcome.runsBat + outcome.extras) % 2 === 1 && outcome.extraType !== 'wide') {
    // Rotate strike on odd runs (wides of 1 stay on strike).
    const tmp = strikerIdx;
    strikerIdx = nonStrikerIdx;
    nonStrikerIdx = tmp;
  } else if (outcome.extraType === 'wide' && outcome.extras % 2 === 0) {
    const tmp = strikerIdx;
    strikerIdx = nonStrikerIdx;
    nonStrikerIdx = tmp;
  }

  // End of over swaps strike and changes bowler.
  if (outcome.legal && legalBallsInInnings % BALLS_PER_OVER === 0) {
    const tmp = strikerIdx;
    strikerIdx = nonStrikerIdx;
    nonStrikerIdx = tmp;
    bowlerOffset += 1;
  }

  const inningsEnded = isInningsComplete(
    { runs: runsInInnings, wickets: wicketsInInnings, legalBalls: legalBallsInInnings },
    state.innings === 2 ? state.target : null,
    state.maxOvers,
    state.maxWickets,
  );

  if (!inningsEnded) {
    return {
      ball,
      inningsEnded: false,
      startedNewCycle: false,
      nextState: {
        ...state,
        legalBallsInInnings,
        runsInInnings,
        wicketsInInnings,
        strikerIdx,
        nonStrikerIdx,
        nextBatterIdx,
        bowlerOffset,
        nextSeq: state.nextSeq + 1,
        rngState: nextRngState,
      },
    };
  }

  if (state.innings === 1) {
    return {
      ball,
      inningsEnded: true,
      startedNewCycle: false,
      nextState: {
        ...state,
        innings: 2,
        legalBallsInInnings: 0,
        runsInInnings: 0,
        wicketsInInnings: 0,
        target: runsInInnings + 1,
        strikerIdx: 0,
        nonStrikerIdx: 1,
        nextBatterIdx: 2,
        bowlerOffset: 0,
        nextSeq: state.nextSeq + 1,
        rngState: nextRngState,
      },
    };
  }

  // Innings 2 ended: immediately loop into a new cycle with no pause; seq keeps increasing.
  return {
    ball,
    inningsEnded: true,
    startedNewCycle: true,
    nextState: {
      ...state,
      cycle: state.cycle + 1,
      innings: 1,
      legalBallsInInnings: 0,
      runsInInnings: 0,
      wicketsInInnings: 0,
      target: null,
      strikerIdx: 0,
      nonStrikerIdx: 1,
      nextBatterIdx: 2,
      bowlerOffset: 0,
      nextSeq: state.nextSeq + 1,
      rngState: nextRngState,
    },
  };
}
