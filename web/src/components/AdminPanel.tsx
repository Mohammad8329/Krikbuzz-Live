import { useCallback, useEffect, useState } from 'react';
import type {
  AdminFanEntry,
  AdminFansResponse,
  BanFanResponse,
  MatchStatus,
  SimulateAction,
  SimulateResponse,
} from '@krikbuzz/shared';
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

  const [fans, setFans] = useState<AdminFanEntry[]>([]);
  const [fansLoading, setFansLoading] = useState(false);
  const [fansError, setFansError] = useState<string | null>(null);
  const [busyFanId, setBusyFanId] = useState<string | null>(null);

  const loadFans = useCallback(async () => {
    setFansLoading(true);
    setFansError(null);
    try {
      const res = await fetch('/api/admin/users', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const body = (await res.json().catch(() => ({}))) as Partial<AdminFansResponse> & {
        error?: string;
      };
      if (!res.ok) {
        setFansError(body.error ?? `HTTP ${res.status}: Failed to load fans`);
        return;
      }
      setFans(body.fans ?? []);
    } catch {
      setFansError('Network error while loading fans.');
    } finally {
      setFansLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadFans();
  }, [loadFans]);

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
          text: 'Match paused indefinitely. It will stay stopped until you click Start.',
        });
      } else if (action === 'start') {
        onStatusChanged('live');
        setFeedback({ kind: 'ok', text: 'Match started — balls will arrive every 2.5 s.' });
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

  async function toggleFanBan(fan: AdminFanEntry) {
    setBusyFanId(fan.id);
    setFansError(null);
    try {
      const nextBanned = !fan.isBanned;
      const res = await fetch(`/api/admin/users/${encodeURIComponent(fan.id)}/ban`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ banned: nextBanned }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<BanFanResponse> & {
        error?: string;
      };
      if (!res.ok || !body.fan) {
        setFansError(body.error ?? `HTTP ${res.status}: Failed to update fan`);
        return;
      }
      setFans((prev) => prev.map((item) => (item.id === body.fan!.id ? body.fan! : item)));
    } catch {
      setFansError('Network error while updating fan status.');
    } finally {
      setBusyFanId(null);
    }
  }

  const isPaused = matchStatus === 'paused';
  const toggleAction: SimulateAction = isPaused ? 'start' : 'stop';

  return (
    <section
      id="panel-admin"
      role="tabpanel"
      aria-labelledby="tab-admin"
      className="card admin-card"
    >
      <div className="section-head">
        <h2>Admin Console</h2>
        <span className={isPaused ? 'role-pill pill-paused' : 'role-pill'}>
          {isPaused ? 'Paused' : 'Running'}
        </span>
      </div>

      <p className="muted admin-desc">
        Controls are restricted to admins. Stopping persists in Postgres so the match stays paused
        across restarts until you start it again.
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
          className={isPaused ? 'btn-primary' : 'btn-danger'}
          disabled={busyAction !== null}
          onClick={() => void runAction(toggleAction)}
        >
          {busyAction === 'start'
            ? 'Starting…'
            : busyAction === 'stop'
              ? 'Stopping…'
              : isPaused
                ? 'Start'
                : 'Pause / Stop'}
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

      <div className="admin-fans">
        <div className="admin-fans-head">
          <h3>Fan Management</h3>
          <button
            type="button"
            className="btn-secondary admin-fans-refresh"
            disabled={fansLoading}
            onClick={() => void loadFans()}
          >
            {fansLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {fansError && (
          <p className="error admin-feedback" role="alert">
            {fansError}
          </p>
        )}

        {!fansLoading && fans.length === 0 && !fansError && (
          <p className="muted-small">No fan accounts found yet.</p>
        )}

        {fans.length > 0 && (
          <ul className="admin-fans-list">
            {fans.map((fan) => (
              <li key={fan.id} className="admin-fan-row">
                <div className="admin-fan-info">
                  <div className="admin-fan-name-line">
                    <span className="admin-fan-name">{fan.name}</span>
                    <span className={fan.isBanned ? 'fan-status-pill is-banned' : 'fan-status-pill'}>
                      {fan.isBanned ? 'Banned' : 'Active'}
                    </span>
                  </div>
                  <span className="admin-fan-email">{fan.email}</span>
                </div>
                <button
                  type="button"
                  className={fan.isBanned ? 'btn-primary admin-fan-btn' : 'btn-danger admin-fan-btn'}
                  disabled={busyFanId === fan.id}
                  onClick={() => void toggleFanBan(fan)}
                >
                  {busyFanId === fan.id
                    ? 'Saving…'
                    : fan.isBanned
                      ? 'Unban'
                      : 'Ban'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
