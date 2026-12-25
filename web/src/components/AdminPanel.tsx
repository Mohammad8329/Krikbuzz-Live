import { useState } from 'react';
import type { MatchStatus, SimulateAction, SimulateResponse } from '@krikbuzz/shared';
import type { ConnectionStatus } from '../hooks/useMatchFeed';

interface AdminPanelProps {
  matchId: string;
  token: string;
  matchStatus: MatchStatus;
  cycle: number;
  lastSeq: number;
  connection: ConnectionStatus;
  onStatusChanged: (status: MatchStatus) => void;
}

export function AdminPanel({
  matchId,
  token,
  matchStatus,
  cycle,
  lastSeq,
  connection,
  onStatusChanged,
}: AdminPanelProps) {
  const [busyAction, setBusyAction] = useState<SimulateAction | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function runAction(action: SimulateAction) {
    setBusyAction(action);
    setFeedback(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<SimulateResponse> & {
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ kind: 'error', text: `HTTP ${res.status}: ${body.error ?? 'Action failed'}` });
        return;
      }

      if (action === 'stop') {
        onStatusChanged('paused');
        setFeedback({
          kind: 'ok',
          text: 'Match paused indefinitely. It will stay stopped until you click Resume.',
        });
      } else if (action === 'start') {
        onStatusChanged('live');
        setFeedback({ kind: 'ok', text: 'Match resumed — balls will arrive every 2.5 s.' });
      } else if (body.ball) {
        setFeedback({
          kind: 'ok',
          text: `Stepped ball #${body.ball.seq} (${body.ball.over}.${body.ball.ball})`,
        });
      }
    } catch {
      setFeedback({ kind: 'error', text: 'Network error while calling /simulate.' });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section
      id="panel-admin"
      role="tabpanel"
      aria-labelledby="tab-admin"
      className="card admin-card"
    >
      <div className="section-head">
        <h2>Admin Console</h2>
        <span className={matchStatus === 'paused' ? 'role-pill pill-paused' : 'role-pill'}>
          {matchStatus === 'paused' ? 'Paused' : 'Running'}
        </span>
      </div>

      <p className="muted admin-desc">
        Controls are restricted to admins. Stopping persists in Postgres so the match stays paused
        across restarts until you resume it.
      </p>

      <dl className="diag-grid">
        <div>
          <dt>Match ID</dt>
          <dd>{matchId}</dd>
        </div>
        <div>
          <dt>Cycle</dt>
          <dd>{cycle}</dd>
        </div>
        <div>
          <dt>Last Seq</dt>
          <dd>#{lastSeq}</dd>
        </div>
        <div>
          <dt>Socket</dt>
          <dd>{connection}</dd>
        </div>
      </dl>

      <div className="admin-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busyAction !== null}
          onClick={() => void runAction('start')}
        >
          {busyAction === 'start' ? 'Starting…' : matchStatus === 'paused' ? 'Resume match' : 'Start'}
        </button>
        <button
          type="button"
          className="btn-danger"
          disabled={busyAction !== null}
          onClick={() => void runAction('stop')}
        >
          {busyAction === 'stop' ? 'Stopping…' : 'Stop / Pause'}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={busyAction !== null}
          onClick={() => void runAction('step')}
        >
          {busyAction === 'step' ? 'Stepping…' : 'Step +1 ball'}
        </button>
      </div>

      {feedback && (
        <p
          className={feedback.kind === 'error' ? 'error admin-feedback' : 'success admin-feedback'}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}
