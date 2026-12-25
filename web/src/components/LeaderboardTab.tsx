import type { LeaderboardEntry } from '@krikbuzz/shared';

interface LeaderboardTabProps {
  entries: LeaderboardEntry[];
  currentUserId?: string;
  compact?: boolean;
}

export function LeaderboardTab({ entries, currentUserId, compact = false }: LeaderboardTabProps) {
  const shown = compact ? entries.slice(0, 10) : entries;

  return (
    <section
      id={compact ? undefined : 'panel-board'}
      role={compact ? undefined : 'tabpanel'}
      aria-labelledby={compact ? undefined : 'tab-board'}
      aria-label={compact ? 'Live leaderboard' : undefined}
      className="card"
    >
      <div className="section-head">
        <h2>Leaderboard</h2>
        <span className="muted-small">Live standings</span>
      </div>

      {shown.length === 0 ? (
        <p className="muted">No predictions yet. Be the first on the board!</p>
      ) : (
        <table className="board-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Fan</th>
              <th scope="col" className="num">
                Preds
              </th>
              <th scope="col" className="num">
                Pts
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <tr
                key={entry.userId}
                className={entry.userId === currentUserId ? 'row-self' : undefined}
              >
                <td>
                  <span className={entry.rank <= 3 ? `rank-badge rank-${entry.rank}` : undefined}>
                    {entry.rank}
                  </span>
                </td>
                <td>
                  {entry.name}
                  {entry.userId === currentUserId ? ' (you)' : ''}
                </td>
                <td className="num">{entry.predictions}</td>
                <td className="num">
                  <strong>{entry.points}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
