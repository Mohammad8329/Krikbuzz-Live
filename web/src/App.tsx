import { type FormEvent, useEffect, useState } from 'react';
import type { AuthResponse, ErrorResponse, HealthResponse, PublicUser } from '@krikbuzz/shared';

type AuthMode = 'login' | 'signup';
type HealthState = 'loading' | 'ok' | 'error';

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
  const [health, setHealth] = useState<HealthState>('loading');
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<PublicUser | null>(readStoredUser);
  const [simResult, setSimResult] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) throw new Error('Health check failed');
        const data = (await res.json()) as HealthResponse;
        if (active) {
          setHealth(data.status === 'ok' ? 'ok' : 'error');
        }
      })
      .catch(() => {
        if (active) setHealth('error');
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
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
        setError(errBody.error || 'Request failed');
        return;
      }

      const data = (await res.json()) as AuthResponse;
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setPassword('');
    } catch {
      setError('Network error. Please try again.');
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
    setError(null);
  }

  async function testAdminGuard() {
    setSimResult(null);
    try {
      const res = await fetch('/api/matches/demo/simulate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action: 'step' }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setSimResult(`HTTP ${res.status}: ${body.error ?? 'OK'}`);
    } catch {
      setSimResult('Network error while calling /api/matches/demo/simulate');
    }
  }

  return (
    <main className="page">
      <header className="header">
        <h1>Krikbuzz Live</h1>
        <p className="subtitle">Phase 1 skeleton: API health &amp; auth</p>
        <p className={`badge badge-${health}`} role="status" aria-live="polite">
          {health === 'loading' && 'Checking API...'}
          {health === 'ok' && 'API online'}
          {health === 'error' && 'API unreachable'}
        </p>
      </header>

      {user ? (
        <section className="card" aria-label="Signed in account">
          <h2>Signed in</h2>
          <p className="field-summary">
            <strong>{user.name}</strong> ({user.email})
          </p>
          <p className="field-summary">
            Role: <span className="role-pill">{user.role}</span>
          </p>
          <div className="actions">
            <button type="button" className="btn-secondary" onClick={testAdminGuard}>
              Test /simulate guard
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
        </section>
      ) : (
        <section className="card" aria-label="Authentication">
          <div className="tabs" role="tablist" aria-label="Auth mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'tab active' : 'tab'}
              onClick={() => {
                setMode('login');
                setError(null);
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
                setError(null);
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

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Please wait...' : mode === 'signup' ? 'Create account' : 'Log in'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
