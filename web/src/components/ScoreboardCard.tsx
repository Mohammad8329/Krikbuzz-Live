import { useMemo } from 'react';
import type { BallRecord, InningsScore, MatchStatus, Scoreboard } from '@krikbuzz/shared';
import { describeBall, formatBallBadge } from '../lib/ballStream';
import { computeMiniScorecard } from '../lib/matchStats';
import { getTeamCode, TeamLogo } from './TeamLogo';

interface ScoreboardCardProps {
  matchStatus: MatchStatus;
  scoreboard: Scoreboard;
  activeInnings: InningsScore;
  firstInnings: InningsScore | null;
  cycleBalls: BallRecord[];
  lastSeq: number;
  currentOverNumber: number;
  currentOverBalls: BallRecord[];
  compact?: boolean;
}

function getCallout(ball: BallRecord | null): { text: string; tone: string } {
  if (!ball) {
    return { text: 'Live', tone: 'neutral' };
  }
  if (ball.wicket) return { text: 'Wicket', tone: 'wicket' };
  if (ball.runsBat === 6) return { text: 'SIX!', tone: 'six' };
  if (ball.runsBat === 4) return { text: 'FOUR!', tone: 'four' };
  if (ball.extraType === 'wide') return { text: 'Wide', tone: 'extra' };
  if (ball.extraType === 'no_ball') return { text: 'No Ball', tone: 'extra' };
  if (ball.runsBat === 0 && ball.extras === 0) return { text: 'Dot Ball', tone: 'neutral' };
  const total = ball.runsBat + ball.extras;
  return { text: total === 1 ? '1 Run' : `${total} Runs`, tone: 'run' };
}

export function ScoreboardCard({
  matchStatus,
  scoreboard,
  activeInnings,
  firstInnings,
  cycleBalls,
  lastSeq,
  currentOverNumber,
  currentOverBalls,
  compact = false,
}: ScoreboardCardProps) {
  const isPaused = matchStatus === 'paused';
  const ballsRemaining = Math.max(0, 120 - activeInnings.legalBalls);
  const runsNeeded =
    scoreboard.currentInnings === 2 && scoreboard.target !== null
      ? Math.max(0, scoreboard.target - activeInnings.runs)
      : null;

  const mini = useMemo(
    () => computeMiniScorecard(cycleBalls, scoreboard.currentInnings, currentOverNumber),
    [cycleBalls, scoreboard.currentInnings, currentOverNumber],
  );

  const callout = isPaused
    ? { text: 'Paused', tone: 'extra' }
    : getCallout(mini.lastBall);

  const emptySlots = Math.max(0, 6 - mini.legalBallsInOver);

  return (
    <section className="score-shell" aria-label="Live scoreboard" aria-live="polite">
      {/* Dark navy broadcast hero card (reference image style) */}
      <div className="score-hero">
        <div className="score-meta">
          <span className={isPaused ? 'match-state state-paused' : 'match-state state-live'}>
            {isPaused ? '⏸ PAUSED BY ADMIN' : '● LIVE'}
          </span>
          <span>
            Inn {scoreboard.currentInnings} · Cycle {scoreboard.cycle} · #{lastSeq}
          </span>
        </div>

        <div className="score-main-row">
          <div className="score-team-side">
            <TeamLogo teamName={activeInnings.battingTeam} size={52} className="score-crest" />
            <div className="score-numbers">
              <span className="team-code-label">
                {getTeamCode(activeInnings.battingTeam)}
                <span className="vs-code"> vs {getTeamCode(activeInnings.bowlingTeam)}</span>
              </span>
              <div className="score-line">
                <span className="runs-wickets">
                  {activeInnings.runs}-{activeInnings.wickets}
                </span>
                <span className="overs-inline">{activeInnings.overs}</span>
              </div>
            </div>
          </div>

          <div className={`callout callout-${callout.tone}`} aria-label="Last ball result">
            {callout.text}
          </div>
        </div>

        <div className="score-footer-bar">
          <span>
            CRR: <strong>{activeInnings.runRate.toFixed(2)}</strong>
          </span>
          {scoreboard.currentInnings === 2 && scoreboard.target !== null && firstInnings ? (
            <span>
              {runsNeeded !== null && runsNeeded > 0
                ? `Need ${runsNeeded} off ${ballsRemaining}b (T:${scoreboard.target})`
                : `Target: ${scoreboard.target}`}
            </span>
          ) : (
            <span className="mini-opp">
              {activeInnings.battingTeam} vs {activeInnings.bowlingTeam}
            </span>
          )}
        </div>
      </div>

      {/* White "This over:" strip with circular ball slots */}
      <div className="this-over-bar" aria-label={`Over ${currentOverNumber} deliveries`}>
        <span className="this-over-label">This over:</span>
        <div className="over-circles">
          {currentOverBalls.map((ball) => {
            const badge = formatBallBadge(ball);
            return (
              <span
                key={ball.seq}
                className={`over-circle tone-${badge.tone}`}
                title={describeBall(ball)}
              >
                {badge.label === '•' ? '0' : badge.label}
              </span>
            );
          })}
          {Array.from({ length: emptySlots }, (_, idx) => (
            <span key={`empty-${idx}`} className="over-circle over-circle-empty" aria-hidden="true" />
          ))}
        </div>
        <span className="over-total">= {mini.overRuns}</span>
      </div>

      {/* Compact live Batter / Bowler table (shown on Feed view only) */}
      {!compact && (mini.batters.length > 0 || mini.bowler) && (
        <div className="mini-stats-card">
          {mini.batters.length > 0 && (
            <table className="mini-table">
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col" className="num">
                    R(B)
                  </th>
                  <th scope="col" className="num">
                    4s
                  </th>
                  <th scope="col" className="num">
                    6s
                  </th>
                  <th scope="col" className="num">
                    SR
                  </th>
                </tr>
              </thead>
              <tbody>
                {mini.batters.map((batter) => (
                  <tr key={batter.name}>
                    <td className="player-name">
                      {batter.name}
                      {batter.onStrike && <span className="striker-dot" title="On strike"> *</span>}
                    </td>
                    <td className="num">
                      <strong>{batter.runs}</strong> ({batter.balls})
                    </td>
                    <td className="num">{batter.fours}</td>
                    <td className="num">{batter.sixes}</td>
                    <td className="num">{batter.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mini-divider-row">
            <span>
              P&apos;ship:{' '}
              <strong>
                {mini.partnershipRuns} ({mini.partnershipBalls})
              </strong>
            </span>
            {mini.lastWicket && (
              <span>
                Last wkt:{' '}
                <strong>
                  {mini.lastWicket.name} {mini.lastWicket.runs} ({mini.lastWicket.balls})
                </strong>
              </span>
            )}
          </div>

          {mini.bowler && (
            <table className="mini-table mini-bowler-table">
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col" className="num">
                    W-R
                  </th>
                  <th scope="col" className="num">
                    Over
                  </th>
                  <th scope="col" className="num">
                    ER
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="player-name">{mini.bowler.name}</td>
                  <td className="num">
                    <strong>
                      {mini.bowler.wickets}-{mini.bowler.runsConceded}
                    </strong>
                  </td>
                  <td className="num">{mini.bowler.overs}</td>
                  <td className="num">{mini.bowler.economy}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
