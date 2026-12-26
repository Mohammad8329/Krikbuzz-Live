import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { AskResponse, ErrorResponse } from '@krikbuzz/shared';
import './AskWidget.css';

interface AskWidgetProps {
  matchId: string;
  matchBadge?: string;
  token: string | null;
  avoidChatComposer?: boolean;
  hidden?: boolean;
  onRequestAuth: () => void;
}

interface AskTurn {
  id: string;
  question: string;
  answer?: string;
  error?: string;
}

const STARTER_CHIPS: ReadonlyArray<{ label: string; question: string }> = [
  { label: 'Top performer stats', question: 'Who is the top scorer?' },
  { label: 'Current run rate', question: 'What is the run rate?' },
  { label: 'Best bowler figures', question: 'Who is the best bowler?' },
  { label: 'Boundary breakdown', question: 'How many boundaries?' },
];

export function AskWidget({
  matchId,
  matchBadge,
  token,
  avoidChatComposer = false,
  hidden = false,
  onRequestAuth,
}: AskWidgetProps) {
  const [open, setOpen] = useState(false);
  const [teaserDismissed, setTeaserDismissed] = useState(false);
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<AskTurn[]>([]);

  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const turnSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = threadRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [history, submitting, open]);

  useEffect(() => {
    if (open && token) {
      inputRef.current?.focus();
    }
  }, [open, token]);

  async function submitQuestion(textToAsk: string) {
    if (!token) return;
    const trimmed = textToAsk.trim();
    if (trimmed.length < 2 || submitting) return;

    const id = `ask-${Date.now()}-${++turnSeqRef.current}`;
    setQuestion('');
    setSubmitting(true);
    setTeaserDismissed(true);
    setHistory((prev) => [...prev, { id, question: trimmed }]);

    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ question: trimmed }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setHistory((prev) =>
          prev.map((turn) =>
            turn.id === id ? { ...turn, error: errBody.error || `HTTP ${res.status}` } : turn,
          ),
        );
        return;
      }

      const body = (await res.json()) as AskResponse;
      setHistory((prev) =>
        prev.map((turn) => (turn.id === id ? { ...turn, answer: body.answer } : turn)),
      );
    } catch {
      setHistory((prev) =>
        prev.map((turn) =>
          turn.id === id ? { ...turn, error: 'Network error while asking the match.' } : turn,
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitQuestion(question);
    }
  }

  function toggleOpen() {
    setTeaserDismissed(true);
    setOpen((prev) => !prev);
  }

  const showTeaser = !open && !teaserDismissed && history.length === 0;

  return (
    <div
      className={[
        'ask-widget-root',
        avoidChatComposer ? 'avoid-composer' : '',
        hidden ? 'is-hidden' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Dimmed scrim on mobile when bottom sheet is open */}
      <div
        className={open ? 'ask-sheet-backdrop is-open' : 'ask-sheet-backdrop'}
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />

      {/* Panel stays mounted so conversation history persists across toggles */}
      <section
        id="ask-popover"
        className={open ? 'ask-popover is-open' : 'ask-popover'}
        role="dialog"
        aria-modal="true"
        aria-label="Match Copilot"
        aria-hidden={!open}
      >
        <div className="ask-sheet-handle" aria-hidden="true" />

        <header className="ask-popover-header">
          <div className="ask-popover-title-wrap">
            <span className="ask-copilot-badge" aria-hidden="true">
              <img src="/cricket-ball.png" alt="" className="ask-ball-img" />
            </span>
            <div>
              <h2 className="ask-popover-title">Match Copilot</h2>
              <p className="ask-popover-subtitle">Knows live match data</p>
            </div>
          </div>

          <div className="ask-header-actions">
            {history.length > 0 && (
              <button
                type="button"
                className="ask-icon-btn"
                aria-label="Start new conversation"
                title="New conversation"
                tabIndex={open ? 0 : -1}
                onClick={() => setHistory([])}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className="ask-icon-btn"
              aria-label="Close Match Copilot"
              tabIndex={open ? 0 : -1}
              onClick={() => setOpen(false)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </header>

        <div ref={threadRef} className="ask-popover-body">
          {matchBadge && (
            <div className="ask-context-pill">
              <span className="ask-context-dot" aria-hidden="true" />
              <span className="ask-context-muted">Watching</span>
              <strong>{matchBadge}</strong>
            </div>
          )}

          {!token ? (
            <div className="ask-guest-box">
              <p className="ask-empty">
                Sign in to ask live stats questions grounded directly in stored match data.
              </p>
              <button
                type="button"
                className="ask-signin-btn"
                tabIndex={open ? 0 : -1}
                onClick={onRequestAuth}
              >
                Sign in to Ask Copilot
              </button>
            </div>
          ) : history.length === 0 ? (
            <div className="ask-zero-state">
              <p className="ask-empty">
                Ask about the current score, run rate, top scorer, bowler figures, last wicket,
                partnership, or boundaries.
              </p>
              <div className="ask-chips" aria-label="Quick prompts">
                {STARTER_CHIPS.map((chip) => (
                  <button
                    key={chip.question}
                    type="button"
                    className="ask-chip"
                    disabled={submitting}
                    tabIndex={open ? 0 : -1}
                    onClick={() => void submitQuestion(chip.question)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="ask-thread" aria-live="polite">
              {history.map((turn) => (
                <div key={turn.id} className="ask-turn">
                  <div className="ask-q">{turn.question}</div>

                  {turn.answer && (
                    <div className="ask-a-block">
                      <span className="ask-ai-avatar" aria-hidden="true">
                        <img src="/cricket-ball.png" alt="" className="ask-ball-img" />
                      </span>
                      <div className="ask-a-content">
                        <div className="ask-checks">
                          <span>✓ Checked current cycle stats</span>
                        </div>
                        <p className="ask-a-text">{turn.answer}</p>
                      </div>
                    </div>
                  )}

                  {turn.error && (
                    <div className="ask-err" role="alert">
                      {turn.error}
                    </div>
                  )}

                  {!turn.answer && !turn.error && (
                    <div className="ask-a-block">
                      <span className="ask-ai-avatar" aria-hidden="true">
                        <img src="/cricket-ball.png" alt="" className="ask-ball-img" />
                      </span>
                      <div className="ask-thinking-card" aria-label="Checking live match data">
                        <span className="ask-shimmer-line" />
                        <span className="ask-shimmer-line short" />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {token && (
          <form onSubmit={handleSubmit} className="ask-composer-wrap">
            <div className="ask-composer-card">
              <label className="sr-only" htmlFor="ask-widget-input">
                Ask about match stats, players or score
              </label>
              <textarea
                ref={inputRef}
                id="ask-widget-input"
                className="ask-textarea"
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about score, stats or players…"
                maxLength={200}
                tabIndex={open ? 0 : -1}
              />
              <div className="ask-composer-footer">
                <span className="ask-composer-hint">Grounded in live DB</span>
                <button
                  type="submit"
                  className="ask-send-circle"
                  aria-label="Send question"
                  disabled={submitting || question.trim().length < 2}
                  tabIndex={open ? 0 : -1}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 19V5M5 12l7-7 7 7" />
                  </svg>
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      <div className="ask-fab-row">
        {showTeaser && (
          <div className="ask-teaser-pill">
            <button type="button" className="ask-teaser-open" onClick={toggleOpen}>
              Ask about match stats &amp; players
            </button>
            <button
              type="button"
              className="ask-teaser-dismiss"
              aria-label="Dismiss assistant tip"
              onClick={() => setTeaserDismissed(true)}
            >
              ×
            </button>
          </div>
        )}

        <button
          type="button"
          className={open ? 'ask-fab is-open' : 'ask-fab'}
          aria-label={open ? 'Close Match Copilot' : 'Open Match Copilot'}
          aria-expanded={open}
          aria-controls="ask-popover"
          onClick={toggleOpen}
        >
          <span className="ask-fab-icon ask-fab-sparkle" aria-hidden="true">
            <img src="/cricket-ball.png" alt="" className="ask-fab-ball" />
          </span>
          <span className="ask-fab-icon ask-fab-close" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </span>
        </button>
      </div>
    </div>
  );
}
