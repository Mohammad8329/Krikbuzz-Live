import type { InningsSummary, MatchTeams } from '@krikbuzz/shared';
import type { MatchStatsRepository } from '../repositories/matchStatsRepository.js';

export async function buildInningsSummary(
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  teams: MatchTeams,
  statsRepository: MatchStatsRepository,
): Promise<InningsSummary> {
  const battingTeam = innings === 1 ? teams.home : teams.away;
  const [score, topScorer, bestBowler, boundaries, bestOver] = await Promise.all([
    statsRepository.getScore(matchId, cycle, innings),
    statsRepository.getTopScorer(matchId, cycle, innings),
    statsRepository.getBestBowler(matchId, cycle, innings),
    statsRepository.getBoundaries(matchId, cycle, innings),
    statsRepository.getBestOver(matchId, cycle, innings),
  ]);

  const highlight1 = topScorer
    ? `Top scorer: ${topScorer.batter} with ${topScorer.runs} off ${topScorer.ballsFaced} balls (${topScorer.fours}x4, ${topScorer.sixes}x6).`
    : `Team finished on ${score.runs}/${score.wickets} in ${score.overs} overs.`;

  const highlight2 = bestBowler
    ? `Best bowling: ${bestBowler.bowler} took ${bestBowler.wickets}/${bestBowler.runsConceded} in ${bestBowler.overs} overs.`
    : `Run rate stood at ${score.runRate.toFixed(2)} across ${score.overs} overs.`;

  const highlight3 = bestOver
    ? `Biggest over: Over ${bestOver.over} yielded ${bestOver.runs} runs (${boundaries.fours} fours, ${boundaries.sixes} sixes in the innings).`
    : `Boundaries hit: ${boundaries.totalBoundaries} (${boundaries.fours} fours, ${boundaries.sixes} sixes).`;

  return {
    matchId,
    cycle,
    innings,
    title: `Innings ${innings} Summary: ${battingTeam} ${score.runs}/${score.wickets} (${score.overs} ov)`,
    highlights: [highlight1, highlight2, highlight3],
  };
}
