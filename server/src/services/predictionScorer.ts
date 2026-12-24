import type { BallRecord, LeaderboardEntry } from '@krikbuzz/shared';
import type { MatchRepository } from '../repositories/matchRepository.js';
import type { PredictionRepository } from '../repositories/predictionRepository.js';
import type { SimulatorBallMeta } from './simulatorManager.js';

export function shouldScoreOver(ball: BallRecord, meta: SimulatorBallMeta): boolean {
  return meta.inningsEnded || (ball.legal && ball.ball === 6);
}

export async function scoreCompletedOverIfNeeded(
  ball: BallRecord,
  meta: SimulatorBallMeta,
  matchRepository: MatchRepository,
  predictionRepository: PredictionRepository,
  onLeaderboard?: (matchId: string, leaderboard: LeaderboardEntry[]) => void,
): Promise<number> {
  if (!shouldScoreOver(ball, meta)) {
    return 0;
  }

  const cycleBalls = await matchRepository.getBallsForCycle(ball.matchId, ball.cycle);
  let overRuns = 0;
  for (const item of cycleBalls) {
    if (item.innings === ball.innings && item.over === ball.over) {
      overRuns += item.runsBat + item.extras;
    }
  }

  const scored = await predictionRepository.scoreOver(
    ball.matchId,
    ball.cycle,
    ball.innings,
    ball.over,
    overRuns,
  );

  if (scored > 0 && onLeaderboard) {
    const leaderboard = await predictionRepository.getLeaderboard(ball.matchId);
    onLeaderboard(ball.matchId, leaderboard);
  }

  return scored;
}
