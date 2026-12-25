import { useMemo, useState } from 'react';
import { getNextOpenOver, type PublicUser } from '@krikbuzz/shared';
import { AdminPanel } from './components/AdminPanel';
import { AskTab } from './components/AskTab';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { FeedTab } from './components/FeedTab';
import { LeaderboardTab } from './components/LeaderboardTab';
import { PredictTab } from './components/PredictTab';
import { ScoreboardCard } from './components/ScoreboardCard';
import { useMatchFeed } from './hooks/useMatchFeed';

type ActiveTab = 'feed' | 'predict' | 'ask' | 'chat' | 'board' | 'admin';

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
  const [activeTab, setActiveTab] = useState<ActiveTab>('feed');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<PublicUser | null>(readStoredUser);

  const isAdmin = user?.role === 'admin';

  const tabItems = useMemo(() => {
    const base: Array<{ key: ActiveTab; label: string }> = [
      { key: 'feed', label: 'Feed' },
      { key: 'predict', label: 'Predict' },
      { key: 'ask', label: 'Ask' },
      { key: 'chat', label: 'Chat' },
      { key: 'board', label: 'Board' },
    ];
    if (isAdmin) {
      base.push({ key: 'admin', label: 'Admin' });
    }
    return base;
  }, [isAdmin]);

  const effectiveTab: ActiveTab =
    activeTab === 'admin' && !isAdmin ? 'feed' : activeTab;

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

  function handleAuthenticated(nextToken: string, nextUser: PublicUser) {
    localStorage.setItem(TOKEN_KEY, nextToken);
    localStorage.setItem(USER_KEY, JSON.stringify(nextUser));
    setToken(nextToken);
    setUser(nextUser);
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    if (activeTab === 'admin') {
      setActiveTab('feed');
    }
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, current: ActiveTab) {
    const idx = tabItems.findIndex((t) => t.key === current);
    if (idx < 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveTab(tabItems[(idx + 1) % tabItems.length]!.key);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveTab(tabItems[(idx - 1 + tabItems.length) % tabItems.length]!.key);
    }
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to match content
      </a>

      <header className="site-header">
        <div className="header-inner">
          <div className="brand">
            <img src="/icon.svg" alt="" width={30} height={30} className="brand-icon" />
            <div>
              <h1>Krikbuzz Live</h1>
              <p className="brand-sub">
                {feed.match
                  ? `${feed.match.teams.home} vs ${feed.match.teams.away}`
                  : 'Live T20 Match Centre'}
              </p>
            </div>
          </div>

          <div className="header-actions">
            <span
              className={`conn-pill conn-${feed.connection}`}
              role="status"
              aria-live="polite"
            >
              {feed.connection === 'live' && '● Live'}
              {feed.connection === 'connecting' && 'Connecting…'}
              {feed.connection === 'reconnecting' &&
                `Retry (${feed.reconnectAttempt})`}
              {feed.connection === 'error' && 'Offline'}
            </span>

            {user ? (
              <div className="user-chip">
                <span className="avatar" aria-hidden="true">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="user-name">{user.name}</span>
                <span className={isAdmin ? 'role-pill pill-admin' : 'role-pill'}>
                  {user.role}
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={handleLogout}
                  aria-label="Log out"
                >
                  Log out
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-header"
                onClick={() => setAuthModalOpen(true)}
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="page" id="main-content">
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
          <div className="match-grid">
            <div className="main-col">
              <ScoreboardCard
                matchStatus={feed.match.status}
                scoreboard={feed.scoreboard}
                activeInnings={activeInnings}
                firstInnings={firstInnings}
                lastSeq={feed.stream.lastSeq || feed.match.lastSeq}
                currentOverNumber={currentOverNumber}
                currentOverBalls={currentOverBalls}
              />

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

              <nav
                id="match-sections"
                className={`nav-tabs cols-${tabItems.length}`}
                role="tablist"
                aria-label="Match sections"
              >
                {tabItems.map((tab) => (
                  <button
                    key={tab.key}
                    id={`tab-${tab.key}`}
                    type="button"
                    role="tab"
                    aria-selected={effectiveTab === tab.key}
                    aria-controls={`panel-${tab.key}`}
                    tabIndex={effectiveTab === tab.key ? 0 : -1}
                    className={
                      effectiveTab === tab.key
                        ? tab.key === 'admin'
                          ? 'nav-tab active tab-admin'
                          : 'nav-tab active'
                        : tab.key === 'admin'
                          ? 'nav-tab tab-admin'
                          : 'nav-tab'
                    }
                    onClick={() => setActiveTab(tab.key)}
                    onKeyDown={(e) => handleTabKeyDown(e, tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>

              {effectiveTab === 'feed' && (
                <FeedTab
                  recentBalls={recentBalls}
                  commentaryBySeq={feed.commentaryBySeq}
                  isPaused={feed.match.status === 'paused'}
                />
              )}

              {effectiveTab === 'predict' && (
                <PredictTab
                  matchId={DEMO_MATCH_ID}
                  token={token}
                  nextOpenOver={nextOpenOver}
                  onRequestAuth={() => setAuthModalOpen(true)}
                />
              )}

              {effectiveTab === 'ask' && (
                <AskTab
                  matchId={DEMO_MATCH_ID}
                  token={token}
                  onRequestAuth={() => setAuthModalOpen(true)}
                />
              )}

              {effectiveTab === 'chat' && (
                <ChatTab
                  matchId={DEMO_MATCH_ID}
                  token={token}
                  messages={feed.chatMessages}
                  onRequestAuth={() => setAuthModalOpen(true)}
                />
              )}

              {effectiveTab === 'board' && (
                <LeaderboardTab entries={feed.leaderboard} currentUserId={user?.id} />
              )}

              {effectiveTab === 'admin' && isAdmin && token && (
                <AdminPanel
                  matchId={DEMO_MATCH_ID}
                  token={token}
                  matchStatus={feed.match.status}
                  cycle={feed.scoreboard.cycle}
                  lastSeq={feed.stream.lastSeq || feed.match.lastSeq}
                  connection={feed.connection}
                  onStatusChanged={feed.setMatchStatus}
                />
              )}
            </div>

            <aside className="side-col" aria-label="Match sidebar">
              <LeaderboardTab entries={feed.leaderboard} currentUserId={user?.id} compact />

              <section className="card info-card">
                <h2>{isAdmin ? 'Admin access' : user ? 'Fan access' : 'Join Krikbuzz Live'}</h2>
                {isAdmin ? (
                  <p className="muted">
                    You have admin privileges. Open the <strong>Admin</strong> tab to pause,
                    resume, or step the live match simulator.
                  </p>
                ) : user ? (
                  <p className="muted">
                    Signed in as <strong>{user.name}</strong>. Predict upcoming overs (10 exact /
                    3 adjacent pts), chat live, and ask stats questions.
                  </p>
                ) : (
                  <div className="gate-box">
                    <p className="muted">
                      Watch live as a guest, or sign in to predict overs, chat, and ask the match.
                    </p>
                    <button
                      type="button"
                      className="btn-primary btn-block"
                      onClick={() => setAuthModalOpen(true)}
                    >
                      Sign in / Create account
                    </button>
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
