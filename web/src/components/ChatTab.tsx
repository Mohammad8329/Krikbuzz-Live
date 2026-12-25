import { type FormEvent, useState } from 'react';
import type { ChatMessage, ErrorResponse } from '@krikbuzz/shared';

const MAX_CHAT_LEN = 300;

interface ChatTabProps {
  matchId: string;
  token: string | null;
  messages: ChatMessage[];
  onRequestAuth: () => void;
}

export function ChatTab({ matchId, token, messages, onRequestAuth }: ChatTabProps) {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const trimmed = text.trim();
    if (!trimmed) return;

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({ error: 'Failed' }))) as ErrorResponse;
        setError(errBody.error || `HTTP ${res.status}`);
        return;
      }

      setText('');
    } catch {
      setError('Network error while sending message.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="panel-chat" role="tabpanel" aria-labelledby="tab-chat" className="card">
      <div className="section-head">
        <h2>Fan chat</h2>
        <span className="muted-small">Max 5 msgs / 10 s</span>
      </div>

      {messages.length === 0 ? (
        <p className="muted">No messages yet. Start the conversation!</p>
      ) : (
        <ol className="chat-list" aria-live="polite">
          {messages.map((msg) => (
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

      {!token ? (
        <div className="gate-box chat-signin-hint">
          <p className="muted">Sign in to post in live fan chat.</p>
          <button type="button" className="btn-primary" onClick={onRequestAuth}>
            Sign in to chat
          </button>
        </div>
      ) : (
        <>
          <form onSubmit={handleSubmit} className="chat-form">
            <label className="sr-only" htmlFor="chat-input">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type a message…"
              maxLength={MAX_CHAT_LEN}
              autoComplete="off"
            />
            <button
              type="submit"
              className="btn-primary"
              disabled={submitting || text.trim().length === 0}
            >
              {submitting ? '…' : 'Send'}
            </button>
          </form>
          <span className="muted-small char-count">
            {text.length}/{MAX_CHAT_LEN}
          </span>
        </>
      )}

      {error && (
        <p className="error chat-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
