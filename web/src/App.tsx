import { type FormEvent, useState } from 'react';
import type {
  AuthResponse,
  ErrorResponse,
  PublicUser,
  SimulateAction,
  SimulateResponse,
} from '@krikbuzz/shared';
import { useMatchFeed } from './hooks/useMatchFeed';
import { describeBall, formatBallBadge } from './lib/ballStream';

type AuthMode = 'login' | 'signup';

const DEMO_MATCH_ID = 'demo';
const MAX_FEED_ITEMS = 50;
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';

function readStoredUser(): PublicUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as PublicUser) : null;
  } catch {
    return null;
  }
}

export function App() {
  const feed = useMatchFeed(DEMO_MATCH_ID);

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<PublicUser | null>(readStoredUser);
  const [simResult, setSimResult] = useState<string | null>(null);

  const activeInnings = feed.scoreboard
    ? feed.scoreboard.innings[feed.scoreboard.currentInnings - 1] ?? feed.scoreboard.innings[0]
    : null;
  const firstInnings = feed.scoreboard?.innings[0] ?? null;

  const recentBalls = [...feed.stream.cycleBalls].reverse().slice(0, MAX_FEED_ITEMS);
  const currentOverNumber =
    activeInnings && activeInnings.legalBalls > 0
      ? Math.floor((activeInnings.legalBalls - 1) / 6) + 1
      : 1;
  const currentOverBalls = feed.stream.cycleBalls.filter(
    (b) =>
      feed.scoreboard !== null &&
      b.innings === feed.scoreboard.currentInnings &&
      b.over === currentOverNumber,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setSimResult(null);
    setSubmitting(true);

    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload = mode === 'signup' ? { email, password, name } : { email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Request failed' }))) as ErrorResponse;
        setAuthError(errBody.error || 'Request failed');
        return;
      }

      const data = (await res.json()) as AuthResponse;
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setPassword('');
    } catch {
      setAuthError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    setSimResult(null);
    setAuthError(null);
  }

  async function sendSimulate(action: SimulateAction) {
    setSimResult(null);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<SimulateResponse> & {
        error?: string;
      };
      if (!res.ok) {
        setSimResult(`HTTP ${res.status}: ${body.error ?? 'Denied'}`);
        return;
      }
      setSimResult(
        body.ball
          ? `Stepped seq #${body.ball.seq} (${body.ball.over}.${body.ball.ball})`
          : `Simulator ${body.running ? 'running' : 'paused'}`,
      );
    } catch {
      setSimResult('Network error while calling /simulate');
    }
  }

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <h1>Krikbuzz Live</h1>
          <p className="subtitle">
            {feed.match ? `${feed.match.teams.home} vs ${feed.match.teams.away}` : 'Live T20 Match Centre'}
          </p>
        </div>
        <span
          className={`conn-pill conn-${feed.connection}`}
          role="status"
          aria-live="polite"
        >
          {feed.connection === 'live' && '● Live'}
          {feed.connection === 'connecting' && 'Connecting…'}
          {feed.connection === 'reconnecting' &&
            `Reconnecting… (${feed.reconnectAttempt})`}
          {feed.connection === 'error' && 'Offline'}
        </span>
      </header>

      {feed.connection === 'reconnecting' && (
        <div className="banner banner-warn" role="status" aria-live="polite">
          Connection lost. Reconnecting from ball #{feed.stream.lastSeq} without gaps…
        </div>
      )}

      {feed.loading && (
        <section className="card" aria-busy="true">
          <p className="muted">Loading live match…</p>
        </section>
      )}

      {!feed.loading && feed.error && (
        <section className="card card-error" role="alert">
          <p>{feed.error}</p>
          <button type="button" className="btn-secondary" onClick={feed.retryNow}>
            Retry
          </button>
        </section>
      )}

      {!feed.loading && feed.match && feed.scoreboard && activeInnings && (
        <>
          <section className="scoreboard" aria-label="Live scoreboard" aria-live="polite">
            <div className="score-meta">
              <span>
                Innings {feed.scoreboard.currentInnings} · Cycle {feed.scoreboard.cycle}
              </span>
              <span>Seq #{feed.stream.lastSeq || feed.match.lastSeq}</span>
            </div>

            <div className="score-main">
              <div>
                <h2 className="batting-team">{activeInnings.battingTeam}</h2>
                <p className="bowling-team">vs {activeInnings.bowlingTeam}</p>
              </div>
              <div className="score-figure">
                <span className="runs-wickets">
                  {activeInnings.runs}/{activeInnings.wickets}
                </span>
                <span className="overs">({activeInnings.overs} ov)</span>
              </div>
            </div>

            <div className="score-stats">
              <span>RR: <strong>{activeInnings.runRate.toFixed(2)}</strong></span>
              {feed.scoreboard.currentInnings === 2 && feed.scoreboard.target !== null && firstInnings && (
                <span>
                  Target: <strong>{feed.scoreboard.target}</strong> ({firstInnings.battingTeam}{' '}
                  {firstInnings.runs}/{firstInnings.wickets})
                </span>
              )}
            </div>

            {currentOverBalls.length > 0 && (
              <div className="over-strip" aria-label={`Over ${currentOverNumber} deliveries`}>
                <span className="over-label">Ov {currentOverNumber}</span>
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

          <section className="card" aria-label="Ball by ball feed">
            <div className="section-head">
              <h2>Ball-by-ball</h2>
              <span className="muted-small">
                {recentBalls.length > 0 ? `Latest ${recentBalls.length}` : 'Waiting for ball…'}
              </span>
            </div>

            {recentBalls.length === 0 ? (
              <p className="muted">No deliveries yet for this cycle. Next ball arrives shortly.</p>
            ) : (
              <ol className="ball-list">
                {recentBalls.map((ball) => {
                  const badge = formatBallBadge(ball);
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
                      </div>
                      <span className="ball-seq">#{ball.seq}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </>
      )}

      <details className="card account-card">
        <summary className="account-summary">
          {user ? `Account: ${user.name} (${user.role})` : 'Sign in / Admin controls'}
        </summary>

        <div className="account-body">
          {user ? (
            <>
              <p className="field-summary">
                <strong>{user.name}</strong> ({user.email}) —{' '}
                <span className="role-pill">{user.role}</span>
              </p>
              <div className="actions">
                <button type="button" className="btn-secondary" onClick={() => void sendSimulate('step')}>
                  Step ball
                </button>
                <button type="button" className="btn-secondary" onClick={() => void sendSimulate('start')}>
                  Start
                </button>
                <button type="button" className="btn-secondary" onClick={() => void sendSimulate('stop')}>
                  Stop
                </button>
                <button type="button" className="btn-danger" onClick={handleLogout}>
                  Log out
                </button>
              </div>
              {simResult && (
                <p className="result" role="status" aria-live="polite">
                  {simResult}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="tabs" role="tablist" aria-label="Auth mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  className={mode === 'login' ? 'tab active' : 'tab'}
                  onClick={() => {
                    setMode('login');
                    setAuthError(null);
                  }}
                >
                  Log in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  className={mode === 'signup' ? 'tab active' : 'tab'}
                  onClick={() => {
                    setMode('signup');
                    setAuthError(null);
                  }}
                >
                  Sign up
                </button>
              </div>

              <form onSubmit={handleSubmit} className="form">
                {mode === 'signup' && (
                  <label className="field">
                    <span>Name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      required
                      maxLength={80}
                    />
                  </label>
                )}

                <label className="field">
                  <span>Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </label>

                <label className="field">
                  <span>Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    minLength={mode === 'signup' ? 8 : 1}
                    required
                  />
                </label>

                {authError && (
                  <p className="error" role="alert">
                    {authError}
                  </p>
                )}

                <button type="submit" className="btn-primary" disabled={submitting}>
                  {submitting ? 'Please wait...' : mode === 'signup' ? 'Create account' : 'Log in'}
                </button>
              </form>
            </>
          )}
        </div>
      </details>
    </main>
  );
}
