import { useEffect } from 'react';
import type { LeaderboardEntry, PublicUser } from '@krikbuzz/shared';
import './ProfileDrawer.css';

interface ProfileDrawerProps {
  open: boolean;
  user: PublicUser | null;
  matchLabel?: string;
  userChatCount: number;
  leaderboardEntry: LeaderboardEntry | null;
  onClose: () => void;
  onLogout: () => void;
}

export function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 1).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[parts.length - 1]!.slice(0, 1)}`.toUpperCase();
}

export function ProfileDrawer({
  open,
  user,
  matchLabel,
  userChatCount,
  leaderboardEntry,
  onClose,
  onLogout,
}: ProfileDrawerProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !user) {
    return null;
  }

  const isAdmin = user.role === 'admin';
  const initials = getUserInitials(user.name);

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-drawer-title"
      >
        <div className="drawer-header">
          <h2 id="profile-drawer-title">Account</h2>
          <button
            type="button"
            className="drawer-close-btn"
            aria-label="Close profile drawer"
            onClick={onClose}
            autoFocus
          >
            ✕
          </button>
        </div>

        <div className="drawer-hero">
          <div className="drawer-avatar-lg" aria-hidden="true">
            {initials}
          </div>
          <div className="drawer-identity">
            <div className="drawer-name-row">
              <strong className="drawer-name">{user.name}</strong>
              <span className={isAdmin ? 'role-pill pill-admin' : 'role-pill'}>
                {user.role}
              </span>
            </div>
            <p className="drawer-email">{user.email}</p>
          </div>
        </div>

        <div className="drawer-body">
          <section className="drawer-section" aria-label="Activity summary">
            <h3 className="drawer-section-title">Match Activity</h3>
            <div className="drawer-stats-grid">
              <div className="drawer-stat">
                <span className="drawer-stat-label">Chat messages</span>
                <strong className="drawer-stat-value">{userChatCount}</strong>
              </div>
              <div className="drawer-stat">
                <span className="drawer-stat-label">Prediction pts</span>
                <strong className="drawer-stat-value">
                  {leaderboardEntry ? leaderboardEntry.points : 0}
                </strong>
              </div>
              <div className="drawer-stat">
                <span className="drawer-stat-label">Predictions</span>
                <strong className="drawer-stat-value">
                  {leaderboardEntry ? leaderboardEntry.predictions : 0}
                </strong>
              </div>
              <div className="drawer-stat">
                <span className="drawer-stat-label">Rank</span>
                <strong className="drawer-stat-value">
                  {leaderboardEntry ? `#${leaderboardEntry.rank}` : '—'}
                </strong>
              </div>
            </div>
          </section>

          <section className="drawer-section" aria-label="Account details">
            <h3 className="drawer-section-title">Details</h3>
            <dl className="drawer-details">
              <div>
                <dt>Access role</dt>
                <dd>{isAdmin ? 'Match Admin' : 'Fan'}</dd>
              </div>
              {matchLabel && (
                <div>
                  <dt>Watching</dt>
                  <dd>{matchLabel}</dd>
                </div>
              )}
            </dl>
          </section>
        </div>

        <footer className="drawer-footer">
          <button
            type="button"
            className="drawer-logout-btn"
            onClick={() => {
              onClose();
              onLogout();
            }}
          >
            Log out
          </button>
        </footer>
      </aside>
    </div>
  );
}
