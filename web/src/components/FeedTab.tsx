import type { BallRecord } from '@krikbuzz/shared';
import type { BallCommentary } from '../hooks/useMatchFeed';
import { describeBall, formatBallBadge } from '../lib/ballStream';

interface FeedTabProps {
  recentBalls: BallRecord[];
  commentaryBySeq: Record<number, BallCommentary>;
  isPaused: boolean;
}

export function FeedTab({ recentBalls, commentaryBySeq, isPaused }: FeedTabProps) {
  return (
    <section id="panel-feed" role="tabpanel" aria-labelledby="tab-feed" className="card">
      <div className="section-head">
        <h2>Ball-by-ball</h2>
        <span className="muted-small">
          {recentBalls.length > 0 ? `Latest ${recentBalls.length}` : 'Waiting for ball…'}
        </span>
      </div>

      {isPaused && (
        <div className="inline-notice" role="status">
          Match is currently paused by an admin. New deliveries resume when restarted.
        </div>
      )}

      {recentBalls.length === 0 ? (
        <p className="muted">No deliveries yet for this cycle. Next ball arrives shortly.</p>
      ) : (
        <ol className="ball-list">
          {recentBalls.map((ball) => {
            const badge = formatBallBadge(ball);
            const commentary = commentaryBySeq[ball.seq];
            return (
              <li key={ball.seq} className="ball-item">
                <span className="ball-over">
                  {ball.over}.{ball.ball}
                </span>
                <span className={`ball-pill tone-${badge.tone}`}>{badge.label}</span>
                <div className="ball-text">
                  <strong>
                    {ball.bowler} to {ball.batter}
                  </strong>
                  <span>{describeBall(ball)}</span>
                  {commentary && (
                    <p className="ball-commentary">
                      <span
                        className={commentary.isAi ? 'tag-ai' : 'tag-template'}
                        aria-label={commentary.isAi ? 'AI commentary' : 'Template commentary'}
                      >
                        {commentary.isAi ? 'AI' : 'Auto'}
                      </span>{' '}
                      {commentary.text}
                    </p>
                  )}
                </div>
                <span className="ball-seq">#{ball.seq}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
