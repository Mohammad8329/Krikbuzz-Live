import type { BallRecord } from '@krikbuzz/shared';

export interface BallStreamState {
  lastSeq: number;
  currentCycle: number;
  cycleBalls: BallRecord[];
}

export type ApplyBallStatus = 'applied' | 'duplicate' | 'gap';

export interface ApplyBallResult {
  status: ApplyBallStatus;
  state: BallStreamState;
}

export function createEmptyBallStreamState(): BallStreamState {
  return {
    lastSeq: 0,
    currentCycle: 1,
    cycleBalls: [],
  };
}

export function applyBall(state: BallStreamState, ball: BallRecord): ApplyBallResult {
  if (ball.seq <= state.lastSeq) {
    return { status: 'duplicate', state };
  }

  // Wait until we have seen at least one ball before enforcing consecutive seq (older cycles may be pruned).
  if (state.lastSeq > 0 && ball.seq > state.lastSeq + 1) {
    return { status: 'gap', state };
  }

  const isNewCycle = state.cycleBalls.length > 0 && ball.cycle > state.currentCycle;
  const cycleBalls = isNewCycle ? [ball] : [...state.cycleBalls, ball];

  return {
    status: 'applied',
    state: {
      lastSeq: ball.seq,
      currentCycle: ball.cycle,
      cycleBalls,
    },
  };
}

export function computeReconnectDelayMs(attempt: number, random: number = Math.random()): number {
  const base = Math.min(10_000, 500 * Math.pow(2, Math.max(0, attempt)));
  const jitter = base * 0.25 * Math.min(1, Math.max(0, random));
  return Math.round(base + jitter);
}

export type BallTone = 'wicket' | 'six' | 'four' | 'extra' | 'dot' | 'run';

export interface BallBadge {
  label: string;
  tone: BallTone;
}

export function formatBallBadge(ball: BallRecord): BallBadge {
  if (ball.wicket) {
    return { label: 'W', tone: 'wicket' };
  }
  if (ball.extraType === 'wide') {
    const total = ball.runsBat + ball.extras;
    return { label: total > 1 ? `Wd+${total - 1}` : 'Wd', tone: 'extra' };
  }
  if (ball.extraType === 'no_ball') {
    const total = ball.runsBat + ball.extras;
    return { label: total > 1 ? `Nb+${total - 1}` : 'Nb', tone: 'extra' };
  }
  if (ball.extraType === 'bye') {
    return { label: `B${ball.extras}`, tone: 'extra' };
  }
  if (ball.extraType === 'leg_bye') {
    return { label: `LB${ball.extras}`, tone: 'extra' };
  }
  if (ball.runsBat === 6) {
    return { label: '6', tone: 'six' };
  }
  if (ball.runsBat === 4) {
    return { label: '4', tone: 'four' };
  }
  if (ball.runsBat === 0) {
    return { label: '•', tone: 'dot' };
  }
  return { label: String(ball.runsBat), tone: 'run' };
}

export function describeBall(ball: BallRecord): string {
  if (ball.wicket) {
    return 'WICKET!';
  }
  if (ball.extraType === 'wide') {
    return ball.extras > 1 ? `Wide + ${ball.extras - 1} run(s)` : 'Wide';
  }
  if (ball.extraType === 'no_ball') {
    return ball.runsBat > 0 ? `No ball, ${ball.runsBat} run(s) off the bat` : 'No ball';
  }
  if (ball.extraType === 'bye') {
    return `${ball.extras} bye(s)`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${ball.extras} leg bye(s)`;
  }
  if (ball.runsBat === 6) return 'SIX!';
  if (ball.runsBat === 4) return 'FOUR!';
  if (ball.runsBat === 0) return 'No run';
  return ball.runsBat === 1 ? '1 run' : `${ball.runsBat} runs`;
}
