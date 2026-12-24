import type { BallRecord, PredictionBucket } from './index.js';
import { BALLS_PER_OVER, MAX_OVERS_T20 } from './scoring.js';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'] as const;

export const EXACT_PREDICTION_POINTS = 10;
export const ADJACENT_PREDICTION_POINTS = 3;
export const MISS_PREDICTION_POINTS = 0;

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) {
    return '0-5';
  }
  if (runs <= 10) {
    return '6-10';
  }
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actualRuns: number,
): { actualBucket: PredictionBucket; points: 0 | 3 | 10 } {
  const actualBucket = runsToBucket(actualRuns);
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  const distance = Math.abs(predictedIdx - actualIdx);

  if (distance === 0) {
    return { actualBucket, points: EXACT_PREDICTION_POINTS };
  }
  if (distance === 1) {
    return { actualBucket, points: ADJACENT_PREDICTION_POINTS };
  }
  return { actualBucket, points: MISS_PREDICTION_POINTS };
}

export function hasOverStarted(
  cycleBalls: readonly BallRecord[],
  targetInnings: 1 | 2,
  targetOver: number,
  currentInnings: 1 | 2,
): boolean {
  if (targetInnings < currentInnings) {
    return true;
  }
  if (targetInnings > currentInnings) {
    return false;
  }

  let legalBallsInInnings = 0;
  for (const ball of cycleBalls) {
    if (ball.innings !== targetInnings) {
      continue;
    }
    if (ball.over >= targetOver) {
      return true;
    }
    if (ball.legal) {
      legalBallsInInnings += 1;
    }
  }

  if (targetOver <= 1) {
    return hasAnyBallInTarget(cycleBalls, targetInnings);
  }
  return legalBallsInInnings >= (targetOver - 1) * BALLS_PER_OVER;
}

function hasAnyBallInTarget(cycleBalls: readonly BallRecord[], targetInnings: 1 | 2): boolean {
  return cycleBalls.some((b) => b.innings === targetInnings);
}

export function getNextOpenOver(
  cycleBalls: readonly BallRecord[],
  currentInnings: 1 | 2,
  maxOvers: number = MAX_OVERS_T20,
): { innings: 1 | 2; over: number } | null {
  let legalBallsInCurrent = 0;
  let maxBallOverSeen = 0;

  for (const ball of cycleBalls) {
    if (ball.innings !== currentInnings) {
      continue;
    }
    if (ball.over > maxBallOverSeen) {
      maxBallOverSeen = ball.over;
    }
    if (ball.legal) {
      legalBallsInCurrent += 1;
    }
  }

  const nextFromLegal = Math.floor(legalBallsInCurrent / BALLS_PER_OVER) + 2;
  const nextFromSeen = maxBallOverSeen > 0 ? maxBallOverSeen + 1 : 1;
  const candidate = Math.max(nextFromLegal, nextFromSeen);

  // If no balls have been bowled yet in current innings, over 1 is still open.
  const openOver = maxBallOverSeen === 0 && legalBallsInCurrent === 0 ? 1 : candidate;

  if (openOver <= maxOvers) {
    return { innings: currentInnings, over: openOver };
  }
  if (currentInnings === 1) {
    return { innings: 2, over: 1 };
  }
  return null;
}
