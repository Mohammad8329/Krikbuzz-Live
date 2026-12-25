import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { AskResponse, ErrorResponse } from '@krikbuzz/shared';
import './AskWidget.css';

interface AskWidgetProps {
  matchId: string;
  matchBadge?: string;
  token: string | null;
  avoidChatComposer?: boolean;
  onRequestAuth: () => void;
}

interface AskTurn {
  id: string;
  question: string;
  answer?: string;
  error?: string;
}

const STARTER_CHIPS: ReadonlyArray<{ icon: string; label: string; question: string }> = [
  { icon: '🏏', label: 'Top performer stats', question: 'Who is the top scorer?' },
  { icon: '📈', label: 'Current run rate', question: 'What is the run rate?' },
  { icon: '⚡', label: 'Best bowler figures', question: 'Who is the best bowler?' },
  { icon: '💥', label: 'Boundary breakdown', question: 'How many boundaries?' },
];

export function AskWidget({
  matchId,
  matchBadge,
  token,
  avoidChatComposer = false,
  onRequestAuth,
}: AskWidgetProps) {
  const [open, setOpen] = useState(false);
  const [teaserDismissed, setTeaserDismissed] = useState(false);
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<AskTurn[]>([]);

  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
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

  function toggleOpen() {
    setTeaserDismissed(true);
    setOpen((prev) => !prev);
  }

  const showTeaser = !open && !teaserDismissed && history.length === 0;

  return (
    <div className={avoidChatComposer ? 'ask-widget-root avoid-composer' : 'ask-widget-root'}>
      {/* Dimmed scrim on mobile when bottom sheet is open */}
      <div
        className={open ? 'ask-sheet-backdrop is-open' : 'ask-sheet-backdrop'}
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />

      {/* Popover/Sheet stays mounted so conversation history persists across toggles */}
      <section
        id="ask-popover"
        className={open ? 'ask-popover is-open' : 'ask-popover'}
        role="dialog"
        aria-modal="true"
        aria-label="Ask the Match AI"
        aria-hidden={!open}
      >
        <div className="ask-sheet-handle" aria-hidden="true" />

        <header className="ask-popover-header">
          <div className="ask-popover-title-wrap">
            <span className="ask-sparkle-badge" aria-hidden="true">
              ✦
            </span>
            <div>
              <h2 className="ask-popover-title">Ask the Match AI</h2>
              {matchBadge && (
                <span className="ask-match-pill">
                  <span className="ask-match-dot" aria-hidden="true" />
                  {matchBadge}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="ask-minimize-btn"
            aria-label="Minimize Ask the Match"
            tabIndex={open ? 0 : -1}
            onClick={() => setOpen(false)}
          >
            ⌄
          </button>
        </header>

        <div ref={threadRef} className="ask-popover-body">
          {!token ? (
            <div className="ask-guest-box">
              <div className="ask-info-box">
                <span aria-hidden="true">💡</span>
                <p>
                  Sign in to ask live stats questions grounded directly in match data.
                </p>
              </div>
              <button
                type="button"
                className="ask-cta-btn"
                tabIndex={open ? 0 : -1}
                onClick={onRequestAuth}
              >
                Sign in to Ask AI →
              </button>
            </div>
          ) : history.length === 0 ? (
            <>
              <div className="ask-info-box">
                <span aria-hidden="true">💡</span>
                <p>
                  Ask anything about live score, run rate, batters, bowlers, partnership, or
                  boundaries.
                </p>
              </div>

              <div className="ask-chips-section">
                <span className="ask-section-label">Quick Suggestions</span>
                <div className="ask-chips" aria-label="Example questions">
                  {STARTER_CHIPS.map((chip) => (
                    <button
                      key={chip.question}
                      type="button"
                      className="ask-chip"
                      disabled={submitting}
                      tabIndex={open ? 0 : -1}
                      onClick={() => void submitQuestion(chip.question)}
                    >
                      <span className="ask-chip-icon" aria-hidden="true">
                        {chip.icon}
                      </span>
                      <span className="ask-chip-text">
                        <strong>{chip.label}</strong>
                        <small>{chip.question}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="ask-thread" aria-live="polite">
              {history.map((turn) => (
                <div key={turn.id} className="ask-turn">
                  <div className="ask-q">{turn.question}</div>
                  {turn.answer && (
                    <div className="ask-a-row">
                      <span className="ask-ai-dot" aria-hidden="true">
                        ✦
                      </span>
                      <div className="ask-a">{turn.answer}</div>
                    </div>
                  )}
                  {turn.error && (
                    <div className="ask-err" role="alert">
                      {turn.error}
                    </div>
                  )}
                  {!turn.answer && !turn.error && (
                    <div className="ask-a-row">
                      <span className="ask-ai-dot" aria-hidden="true">
                        ✦
                      </span>
                      <div className="ask-thinking-card" aria-label="Thinking">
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
          <form onSubmit={handleSubmit} className="ask-popover-composer">
            <div className="ask-input-wrap">
              <label className="sr-only" htmlFor="ask-widget-input">
                Ask a match question
              </label>
              <input
                ref={inputRef}
                id="ask-widget-input"
                type="text"
                className="ask-input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about live score, stats, batters…"
                maxLength={200}
                tabIndex={open ? 0 : -1}
              />
              <span className="ask-input-sparkle" aria-hidden="true">
                ✦
              </span>
            </div>
            <button
              type="submit"
              className="ask-cta-btn"
              disabled={submitting || question.trim().length < 2}
              tabIndex={open ? 0 : -1}
            >
              {submitting ? 'Checking…' : 'Ask AI →'}
            </button>
          </form>
        )}
      </section>

      <div className="ask-fab-row">
        {showTeaser && (
          <div className="ask-teaser-pill">
            <button
              type="button"
              className="ask-teaser-open"
              onClick={toggleOpen}
            >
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
          aria-label={open ? 'Close Ask the Match' : 'Open Ask the Match'}
          aria-expanded={open}
          aria-controls="ask-popover"
          onClick={toggleOpen}
        >
          <span className="ask-fab-icon ask-fab-sparkle" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="23"
              height="23"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
              <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
            </svg>
          </span>
          <span className="ask-fab-icon ask-fab-close" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </span>
        </button>
      </div>
    </div>
  );
}
