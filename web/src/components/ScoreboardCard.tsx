import type { BallRecord, InningsScore, MatchStatus, Scoreboard } from '@krikbuzz/shared';
import { describeBall, formatBallBadge } from '../lib/ballStream';

interface ScoreboardCardProps {
  matchStatus: MatchStatus;
  scoreboard: Scoreboard;
  activeInnings: InningsScore;
  firstInnings: InningsScore | null;
  lastSeq: number;
  currentOverNumber: number;
  currentOverBalls: BallRecord[];
}

export function ScoreboardCard({
  matchStatus,
  scoreboard,
  activeInnings,
  firstInnings,
  lastSeq,
  currentOverNumber,
  currentOverBalls,
}: ScoreboardCardProps) {
  const isPaused = matchStatus === 'paused';
  const ballsRemaining = Math.max(0, 120 - activeInnings.legalBalls);
  const runsNeeded =
    scoreboard.currentInnings === 2 && scoreboard.target !== null
      ? Math.max(0, scoreboard.target - activeInnings.runs)
      : null;

  return (
    <section className="scoreboard" aria-label="Live scoreboard" aria-live="polite">
      <div className="score-meta">
        <span className={isPaused ? 'match-state state-paused' : 'match-state state-live'}>
          {isPaused ? '⏸ PAUSED BY ADMIN' : '● LIVE T20'}
        </span>
        <span>
          Inn {scoreboard.currentInnings} · Cycle {scoreboard.cycle} · #{lastSeq}
        </span>
      </div>

      <div className="score-main">
        <div className="team-block">
          <h2 className="batting-team">{activeInnings.battingTeam}</h2>
          <p className="bowling-team">vs {activeInnings.bowlingTeam}</p>
        </div>
        <div className="score-figure">
          <span className="runs-wickets">
            {activeInnings.runs}/{activeInnings.wickets}
          </span>
          <span className="overs">({activeInnings.overs} / 20 ov)</span>
        </div>
      </div>

      <div className="score-stats">
        <span>
          CRR <strong>{activeInnings.runRate.toFixed(2)}</strong>
        </span>
        {scoreboard.currentInnings === 2 && scoreboard.target !== null && firstInnings && (
          <span>
            Target <strong>{scoreboard.target}</strong> ({firstInnings.battingTeam}{' '}
            {firstInnings.runs}/{firstInnings.wickets})
          </span>
        )}
      </div>

      {runsNeeded !== null && runsNeeded > 0 && (
        <p className="chase-line">
          Need <strong>{runsNeeded}</strong> run{runsNeeded === 1 ? '' : 's'} from{' '}
          <strong>{ballsRemaining}</strong> ball{ballsRemaining === 1 ? '' : 's'}
        </p>
      )}

      {currentOverBalls.length > 0 && (
        <div className="over-strip" aria-label={`Over ${currentOverNumber} deliveries`}>
          <span className="over-label">Over {currentOverNumber}</span>
          <div className="over-pills">
            {currentOverBalls.map((ball) => {
              const badge = formatBallBadge(ball);
              return (
                <span
                  key={ball.seq}
                  className={`ball-pill tone-${badge.tone}`}
                  title={describeBall(ball)}
                >
                  {badge.label}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
