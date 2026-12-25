import { type FormEvent, useState } from 'react';
import type { AskResponse, ErrorResponse } from '@krikbuzz/shared';

interface AskTabProps {
  matchId: string;
  token: string | null;
  onRequestAuth: () => void;
}

const PRESETS = [
  'Who is the top scorer?',
  'What is the run rate?',
  'Who is the best bowler?',
  'Last wicket?',
  'Who will win?',
];

export function AskTab({ matchId, token, onRequestAuth }: AskTabProps) {
  const [question, setQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(textToAsk: string) {
    if (!token) return;
    const trimmed = textToAsk.trim();
    if (!trimmed) return;

    setError(null);
    setAnswer(null);
    setSubmitting(true);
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
        setError(errBody.error || `HTTP ${res.status}`);
        return;
      }

      const body = (await res.json()) as AskResponse;
      setAnswer(body.answer);
    } catch {
      setError('Network error while asking the match.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section id="panel-ask" role="tabpanel" aria-labelledby="tab-ask" className="card">
      <div className="section-head">
        <h2>Ask the match</h2>
        <span className="muted-small">Facts from live DB only</span>
      </div>

      {!token ? (
        <div className="gate-box">
          <p className="muted">Sign in to ask live stats questions grounded in match data.</p>
          <button type="button" className="btn-primary" onClick={onRequestAuth}>
            Sign in to ask
          </button>
        </div>
      ) : (
        <>
          <div className="chip-row" aria-label="Example questions">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="chip"
                disabled={submitting}
                onClick={() => {
                  setQuestion(preset);
                  void submitQuestion(preset);
                }}
              >
                {preset}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="chat-form">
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
              disabled={submitting || question.trim().length < 2}
            >
              {submitting ? '…' : 'Ask'}
            </button>
          </form>

          {error && (
            <p className="error chat-error" role="alert">
              {error}
            </p>
          )}

          {answer && (
            <div className="ask-answer" role="status" aria-live="polite">
              {answer}
            </div>
          )}
        </>
      )}
    </section>
  );
}
