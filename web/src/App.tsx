import { useEffect, useMemo, useState } from 'react';
import { getNextOpenOver, type PublicUser } from '@krikbuzz/shared';
import { AdminPanel } from './components/AdminPanel';
import { AskWidget } from './components/AskWidget';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { FeedTab } from './components/FeedTab';
import { LeaderboardTab } from './components/LeaderboardTab';
import { NavBar, type ActiveTab, type NavItem } from './components/NavBar';
import { PredictTab } from './components/PredictTab';
import { getUserInitials, ProfileDrawer } from './components/ProfileDrawer';
import { ScoreboardCard } from './components/ScoreboardCard';
import { getTeamCode, TeamLogo } from './components/TeamLogo';
import { useMatchFeed } from './hooks/useMatchFeed';

const DEMO_MATCH_ID = 'demo';
const MAX_FEED_ITEMS = 50;
const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const THEME_KEY = 'krikbuzz_theme';

type Theme = 'light' | 'dark';

function readInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage/media query errors.
  }
  return 'light';
}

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
  const [profileDrawerOpen, setProfileDrawerOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(readInitialTheme);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors.
    }
  }, [theme]);
  const [user, setUser] = useState<PublicUser | null>(readStoredUser);

  const isAdmin = user?.role === 'admin';

  const navItems: NavItem[] = useMemo(() => {
    const base: NavItem[] = [
      { key: 'feed', label: 'Feed' },
      { key: 'predict', label: 'Predict' },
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

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to match content
      </a>

      <header className="site-header">
        <div className="header-inner">
          <div className="header-left">
            <span
              className={`conn-pill conn-${feed.connection}`}
              role="status"
              aria-live="polite"
            >
              {feed.connection === 'live' && '• LIVE'}
              {feed.connection === 'connecting' && 'CONNECTING'}
              {feed.connection === 'reconnecting' && `RETRY (${feed.reconnectAttempt})`}
              {feed.connection === 'error' && 'OFFLINE'}
            </span>
            {feed.match && (
              <p className="brand-sub">
                {getTeamCode(feed.match.teams.home)} vs {getTeamCode(feed.match.teams.away)} · T20
              </p>
            )}
          </div>

          <div className="brand">
            <img src="/icon.svg" alt="" width={28} height={28} className="brand-icon" />
            <h1>Krikbuzz</h1>
          </div>

          <div className="header-actions">
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              className={theme === 'dark' ? 'theme-switch is-dark' : 'theme-switch'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              <span className="theme-switch-thumb" aria-hidden="true" />
              <span className="theme-switch-icon is-sun" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                  <circle cx="12" cy="12" r="4.5" />
                  <path
                    d="M12 2.5v2.3M12 19.2v2.3M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="theme-switch-icon is-moon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor">
                  <path d="M20.3 14.5A8.5 8.5 0 0 1 9.5 3.7a8.5 8.5 0 1 0 10.8 10.8z" />
                </svg>
              </span>
            </button>

            {user ? (
              <button
                type="button"
                className="avatar-trigger"
                aria-label={`Open profile for ${user.name}`}
                aria-haspopup="dialog"
                aria-expanded={profileDrawerOpen}
                onClick={() => setProfileDrawerOpen(true)}
              >
                <span className="avatar" aria-hidden="true">
                  {getUserInitials(user.name)}
                </span>
              </button>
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

        <div className="desktop-nav-bar">
          <NavBar
            items={navItems}
            activeTab={effectiveTab}
            onSelect={setActiveTab}
            variant="desktop"
          />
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
                cycleBalls={feed.stream.cycleBalls}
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

              {effectiveTab === 'chat' && (
                <ChatTab
                  matchId={DEMO_MATCH_ID}
                  roomTitle={`${getTeamCode(feed.match.teams.home)} vs ${getTeamCode(feed.match.teams.away)} · Live Chat`}
                  token={token}
                  currentUser={user ? { id: user.id, name: user.name } : null}
                  messages={feed.chatMessages}
                  connection={feed.connection}
                  reconnectAttempt={feed.reconnectAttempt}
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
              <section className="card matchup-card" aria-label="Match fixture">
                <div className="matchup-team">
                  <TeamLogo teamName={feed.match.teams.home} size={42} />
                  <span>{getTeamCode(feed.match.teams.home)}</span>
                </div>
                <span className="matchup-vs">VS</span>
                <div className="matchup-team">
                  <TeamLogo teamName={feed.match.teams.away} size={42} />
                  <span>{getTeamCode(feed.match.teams.away)}</span>
                </div>
              </section>

              <LeaderboardTab entries={feed.leaderboard} currentUserId={user?.id} compact />

              <section className="card info-card">
                <h2>{isAdmin ? 'Admin access' : user ? 'Fan access' : 'Join Krikbuzz Live'}</h2>
                {isAdmin ? (
                  <p className="muted">
                    Open the <strong>Admin</strong> tab to pause, resume, or step the live match
                    simulator.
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

      <NavBar
        items={navItems}
        activeTab={effectiveTab}
        onSelect={setActiveTab}
        variant="mobile"
      />

      <AskWidget
        matchId={DEMO_MATCH_ID}
        matchBadge={
          feed.match
            ? `${getTeamCode(feed.match.teams.home)} vs ${getTeamCode(feed.match.teams.away)} · ${feed.match.status === 'paused' ? 'PAUSED' : 'LIVE'}`
            : undefined
        }
        token={token}
        avoidChatComposer={effectiveTab === 'chat'}
        onRequestAuth={() => setAuthModalOpen(true)}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <ProfileDrawer
        open={profileDrawerOpen}
        user={user}
        matchLabel={
          feed.match ? `${feed.match.teams.home} vs ${feed.match.teams.away}` : undefined
        }
        userChatCount={
          user ? feed.chatMessages.filter((m) => m.userId === user.id).length : 0
        }
        leaderboardEntry={
          user ? feed.leaderboard.find((e) => e.userId === user.id) ?? null : null
        }
        onClose={() => setProfileDrawerOpen(false)}
        onLogout={handleLogout}
      />
    </div>
  );
}
