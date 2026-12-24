import type { BallRecord, InningsScore, MatchTeams, Scoreboard } from '@krikbuzz/shared';

export const MAX_OVERS_T20 = 20;
export const MAX_WICKETS = 10;
export const BALLS_PER_OVER = 6;

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / BALLS_PER_OVER);
  const remainingBalls = safeBalls % BALLS_PER_OVER;
  return `${completedOvers}.${remainingBalls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  const overs = legalBalls / BALLS_PER_OVER;
  return Math.round((runs / overs) * 100) / 100;
}

export function isLegalDelivery(ball: Pick<BallRecord, 'extraType'>): boolean {
  return ball.extraType !== 'wide' && ball.extraType !== 'no_ball';
}

export function computeInningsScore(
  balls: readonly BallRecord[],
  innings: 1 | 2,
  battingTeam: string,
  bowlingTeam: string,
): InningsScore {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of balls) {
    if (ball.innings !== innings) {
      continue;
    }
    runs += ball.runsBat + ball.extras;
    if (ball.wicket) {
      wickets += 1;
    }
    if (ball.legal) {
      legalBalls += 1;
    }
  }

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
  };
}

export function isInningsComplete(
  score: Pick<InningsScore, 'runs' | 'wickets' | 'legalBalls'>,
  target: number | null = null,
  maxOvers: number = MAX_OVERS_T20,
  maxWickets: number = MAX_WICKETS,
): boolean {
  if (score.legalBalls >= maxOvers * BALLS_PER_OVER) {
    return true;
  }
  if (score.wickets >= maxWickets) {
    return true;
  }
  if (target !== null && score.runs >= target) {
    return true;
  }
  return false;
}

export function computeScoreboard(
  balls: readonly BallRecord[],
  teams: MatchTeams,
  cycle: number,
): Scoreboard {
  const cycleBalls = balls.filter((b) => b.cycle === cycle);
  const innings1 = computeInningsScore(cycleBalls, 1, teams.home, teams.away);
  const hasInnings2 = cycleBalls.some((b) => b.innings === 2);

  if (!hasInnings2) {
    return {
      cycle,
      currentInnings: 1,
      target: null,
      innings: [innings1],
    };
  }

  const innings2 = computeInningsScore(cycleBalls, 2, teams.away, teams.home);
  return {
    cycle,
    currentInnings: 2,
    target: innings1.runs + 1,
    innings: [innings1, innings2],
  };
}
