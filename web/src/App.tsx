import { type FormEvent, useState } from 'react';
import {
  getNextOpenOver,
  PREDICTION_BUCKETS,
  type AskResponse,
  type AuthResponse,
  type ErrorResponse,
  type PredictionBucket,
  type PredictionResponse,
  type PublicUser,
  type SimulateAction,
  type SimulateResponse,
} from '@krikbuzz/shared';
import { useMatchFeed } from './hooks/useMatchFeed';
import { describeBall, formatBallBadge } from './lib/ballStream';

type AuthMode = 'login' | 'signup';
type ActiveTab = 'feed' | 'predict' | 'ask' | 'chat' | 'board';

const DEMO_MATCH_ID = 'demo';
const MAX_FEED_ITEMS = 50;
const MAX_CHAT_LEN = 300;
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
  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');

  // Auth state
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<PublicUser | null>(readStoredUser);
  const [simResult, setSimResult] = useState<string | null>(null);

  // Prediction state
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [predSubmitting, setPredSubmitting] = useState(false);
  const [predStatus, setPredStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Chat state
  const [chatText, setChatText] = useState('');
  const [chatSubmitting, setChatSubmitting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Ask the match state
  const [question, setQuestion] = useState('');
  const [askSubmitting, setAskSubmitting] = useState(false);
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);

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

  const nextOpenOver = feed.scoreboard
    ? getNextOpenOver(feed.stream.cycleBalls, feed.scoreboard.currentInnings)
    : null;

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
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
    setPredStatus(null);
    setChatError(null);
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

  async function handlePredictionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !nextOpenOver) return;
    setPredStatus(null);
    setPredSubmitting(true);

    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          innings: nextOpenOver.innings,
          over: nextOpenOver.over,
          bucket,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setPredStatus({ kind: 'error', text: errBody.error || `HTTP ${res.status}` });
        return;
      }
      const body = (await res.json()) as PredictionResponse;
      setPredStatus({
        kind: 'ok',
        text: `Locked in "${body.prediction.bucket}" for Innings ${body.prediction.innings}, Over ${body.prediction.over}.`,
      });
    } catch {
      setPredStatus({ kind: 'error', text: 'Network error while saving prediction.' });
    } finally {
      setPredSubmitting(false);
    }
  }

  async function handleChatSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const trimmed = chatText.trim();
    if (!trimmed) return;

    setChatError(null);
    setChatSubmitting(true);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setChatError(errBody.error || `HTTP ${res.status}`);
        return;
      }

      setChatText('');
    } catch {
      setChatError('Network error while sending message.');
    } finally {
      setChatSubmitting(false);
    }
  }

  async function submitQuestion(textToAsk: string) {
    if (!token) return;
    const trimmed = textToAsk.trim();
    if (!trimmed) return;

    setAskError(null);
    setAskAnswer(null);
    setAskSubmitting(true);
    try {
      const res = await fetch(`/api/matches/${DEMO_MATCH_ID}/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ question: trimmed }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setAskError(errBody.error || `HTTP ${res.status}`);
        return;
      }

      const body = (await res.json()) as AskResponse;
      setAskAnswer(body.answer);
    } catch {
      setAskError('Network error while asking the match.');
    } finally {
      setAskSubmitting(false);
    }
  }

  function handleAskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  const TAB_ORDER: readonly ActiveTab[] = ['feed', 'predict', 'ask', 'chat', 'board'];

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, current: ActiveTab) {
    const idx = TAB_ORDER.indexOf(current);
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveTab(TAB_ORDER[(idx + 1) % TAB_ORDER.length]!);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveTab(TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length]!);
    }
  }

  return (
    <main className="page" id="main-content">
      <a href="#match-sections" className="skip-link">
        Skip to match sections
      </a>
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

          {feed.latestSummary && (
            <section className="card summary-card" aria-label="Innings summary">
              <h2>{feed.latestSummary.title}</h2>
              <ul className="summary-list">
                {feed.latestSummary.highlights.map((highlight, idx) => (
                  <li key={idx}>{highlight}</li>
                ))}
              </ul>
            </section>
          )}

          <nav id="match-sections" className="nav-tabs" role="tablist" aria-label="Match sections">
            {(
              [
                ['feed', 'Feed'],
                ['predict', 'Predict'],
                ['ask', 'Ask'],
                ['chat', 'Chat'],
                ['board', 'Board'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                id={`tab-${key}`}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                aria-controls={`panel-${key}`}
                tabIndex={activeTab === key ? 0 : -1}
                className={activeTab === key ? 'nav-tab active' : 'nav-tab'}
                onClick={() => setActiveTab(key)}
                onKeyDown={(e) => handleTabKeyDown(e, key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {activeTab === 'feed' && (
            <section
              id="panel-feed"
              role="tabpanel"
              aria-labelledby="tab-feed"
              className="card"
            >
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
                    const commentary = feed.commentaryBySeq[ball.seq];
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
          )}

          {activeTab === 'predict' && (
            <section
              id="panel-predict"
              role="tabpanel"
              aria-labelledby="tab-predict"
              className="card"
            >
              <div className="section-head">
                <h2>Predict next over</h2>
                <span className="muted-small">Exact 10 pts · Adjacent 3 pts</span>
              </div>

              {!user ? (
                <p className="muted">Sign in below to submit your prediction.</p>
              ) : !nextOpenOver ? (
                <p className="muted">No more overs left to predict in this cycle.</p>
              ) : (
                <form onSubmit={handlePredictionSubmit} className="form">
                  <p className="field-summary">
                    Open for prediction:{' '}
                    <strong>
                      Innings {nextOpenOver.innings} · Over {nextOpenOver.over}
                    </strong>
                  </p>
                  <fieldset className="bucket-grid">
                    <legend className="sr-only">Runs bucket for over {nextOpenOver.over}</legend>
                    {PREDICTION_BUCKETS.map((option) => (
                      <label
                        key={option}
                        className={bucket === option ? 'bucket-option selected' : 'bucket-option'}
                      >
                        <input
                          type="radio"
                          name="bucket"
                          value={option}
                          checked={bucket === option}
                          onChange={() => setBucket(option)}
                        />
                        <span>{option} runs</span>
                      </label>
                    ))}
                  </fieldset>

                  {predStatus && (
                    <p
                      className={predStatus.kind === 'error' ? 'error' : 'success'}
                      role={predStatus.kind === 'error' ? 'alert' : 'status'}
                    >
                      {predStatus.text}
                    </p>
                  )}

                  <button type="submit" className="btn-primary" disabled={predSubmitting}>
                    {predSubmitting ? 'Submitting…' : `Lock Over ${nextOpenOver.over} prediction`}
                  </button>
                </form>
              )}
            </section>
          )}

          {activeTab === 'ask' && (
            <section
              id="panel-ask"
              role="tabpanel"
              aria-labelledby="tab-ask"
              className="card"
            >
              <div className="section-head">
                <h2>Ask the match</h2>
                <span className="muted-small">Facts from live DB only</span>
              </div>

              {!user ? (
                <p className="muted">Sign in below to ask questions about the match.</p>
              ) : (
                <>
                  <div className="chip-row" aria-label="Example questions">
                    {[
                      'Who is the top scorer?',
                      'What is the run rate?',
                      'Who is the best bowler?',
                      'Who will win?',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="chip"
                        disabled={askSubmitting}
                        onClick={() => {
                          setQuestion(preset);
                          void submitQuestion(preset);
                        }}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleAskSubmit} className="chat-form">
                    <label className="sr-only" htmlFor="ask-input">
                      Ask a match question
                    </label>
                    <input
                      id="ask-input"
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="e.g. Who is the top scorer?"
                      maxLength={200}
                    />
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={askSubmitting || question.trim().length < 2}
                    >
                      {askSubmitting ? '…' : 'Ask'}
                    </button>
                  </form>

                  {askError && (
                    <p className="error chat-error" role="alert">
                      {askError}
                    </p>
                  )}

                  {askAnswer && (
                    <div className="ask-answer" role="status" aria-live="polite">
                      {askAnswer}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {activeTab === 'chat' && (
            <section
              id="panel-chat"
              role="tabpanel"
              aria-labelledby="tab-chat"
              className="card"
            >
              <div className="section-head">
                <h2>Fan chat</h2>
                <span className="muted-small">Max 5 msgs / 10 s</span>
              </div>

              {feed.chatMessages.length === 0 ? (
                <p className="muted">No messages yet. Say hello!</p>
              ) : (
                <ol className="chat-list" aria-live="polite">
                  {feed.chatMessages.map((msg) => (
                    <li key={msg.id} className="chat-item">
                      <div className="chat-meta">
                        <strong>{msg.userName}</strong>
                        <span className="muted-small">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="chat-text">{msg.text}</p>
                    </li>
                  ))}
                </ol>
              )}

              {!user ? (
                <p className="muted chat-signin-hint">Sign in below to join the chat.</p>
              ) : (
                <form onSubmit={handleChatSubmit} className="chat-form">
                  <label className="sr-only" htmlFor="chat-input">
                    Chat message
                  </label>
                  <input
                    id="chat-input"
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Type a message…"
                    maxLength={MAX_CHAT_LEN}
                    autoComplete="off"
                  />
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={chatSubmitting || chatText.trim().length === 0}
                  >
                    {chatSubmitting ? '…' : 'Send'}
                  </button>
                </form>
              )}
              {user && (
                <span className="muted-small char-count">
                  {chatText.length}/{MAX_CHAT_LEN}
                </span>
              )}
              {chatError && (
                <p className="error chat-error" role="alert">
                  {chatError}
                </p>
              )}
            </section>
          )}

          {activeTab === 'board' && (
            <section
              id="panel-board"
              role="tabpanel"
              aria-labelledby="tab-board"
              className="card"
            >
              <div className="section-head">
                <h2>Leaderboard</h2>
                <span className="muted-small">Live standings</span>
              </div>

              {feed.leaderboard.length === 0 ? (
                <p className="muted">No predictions yet. Be the first on the board!</p>
              ) : (
                <table className="board-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Fan</th>
                      <th scope="col" className="num">Preds</th>
                      <th scope="col" className="num">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feed.leaderboard.map((entry) => (
                      <tr key={entry.userId}>
                        <td>{entry.rank}</td>
                        <td>{entry.name}</td>
                        <td className="num">{entry.predictions}</td>
                        <td className="num"><strong>{entry.points}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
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

              <form onSubmit={handleAuthSubmit} className="form">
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
