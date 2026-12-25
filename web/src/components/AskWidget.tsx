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

const PRESETS = [
  'Who is the top scorer?',
  'What is the run rate?',
  'Who is the best bowler?',
  'Last wicket?',
  'Who will win?',
];

export function AskWidget({
  matchId,
  matchBadge,
  token,
  avoidChatComposer = false,
  onRequestAuth,
}: AskWidgetProps) {
  const [open, setOpen] = useState(false);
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

  return (
    <div className={avoidChatComposer ? 'ask-widget-root avoid-composer' : 'ask-widget-root'}>
      {/* Popover stays mounted so conversation history persists across minimize/reopen */}
      <section
        id="ask-popover"
        className={open ? 'ask-popover is-open' : 'ask-popover'}
        aria-label="Ask the match AI"
        aria-hidden={!open}
      >
        <header className="ask-popover-header">
          <div className="ask-popover-title-wrap">
            <span className="ask-sparkle-badge" aria-hidden="true">
              ✦
            </span>
            <div>
              <h2 className="ask-popover-title">Ask the Match</h2>
              {matchBadge && <span className="ask-match-badge">{matchBadge}</span>}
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
              <p>Sign in to ask live stats questions grounded in stored match data.</p>
              <button
                type="button"
                className="ask-signin-btn"
                tabIndex={open ? 0 : -1}
                onClick={onRequestAuth}
              >
                Sign in to ask
              </button>
            </div>
          ) : (
            <>
              <div className="ask-chips" aria-label="Example questions">
                {PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="ask-chip"
                    disabled={submitting}
                    tabIndex={open ? 0 : -1}
                    onClick={() => void submitQuestion(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {history.length === 0 ? (
                <p className="ask-empty">
                  Ask anything about the live score, run rate, batters, bowlers, partnership, or
                  boundaries.
                </p>
              ) : (
                <div className="ask-thread" aria-live="polite">
                  {history.map((turn) => (
                    <div key={turn.id} className="ask-turn">
                      <div className="ask-q">{turn.question}</div>
                      {turn.answer && <div className="ask-a">{turn.answer}</div>}
                      {turn.error && (
                        <div className="ask-err" role="alert">
                          {turn.error}
                        </div>
                      )}
                      {!turn.answer && !turn.error && (
                        <div className="ask-thinking">Checking match data…</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {token && (
          <form onSubmit={handleSubmit} className="ask-popover-composer">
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
              placeholder="Ask about score, stats…"
              maxLength={200}
              tabIndex={open ? 0 : -1}
            />
            <button
              type="submit"
              className="ask-send-btn"
              disabled={submitting || question.trim().length < 2}
              tabIndex={open ? 0 : -1}
            >
              {submitting ? '…' : 'Ask'}
            </button>
          </form>
        )}
      </section>

      <button
        type="button"
        className={open ? 'ask-fab is-open' : 'ask-fab'}
        aria-label={open ? 'Close Ask the Match' : 'Open Ask the Match'}
        aria-expanded={open}
        aria-controls="ask-popover"
        onClick={() => setOpen((prev) => !prev)}
      >
        {open ? (
          <span className="ask-fab-close" aria-hidden="true">
            ×
          </span>
        ) : (
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
            <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
          </svg>
        )}
      </button>
    </div>
  );
}
