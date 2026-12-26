import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ChatMessage, ChatResponse, ErrorResponse } from '@krikbuzz/shared';
import type { ConnectionStatus } from '../hooks/useMatchFeed';
import {
  getUserColor,
  MAX_RENDERED_CHAT_MESSAGES,
  mergeChatMessages,
  type PendingChatMessage,
} from '../lib/chatUtils';
import './ChatTab.css';

const MAX_CHAT_LEN = 4096;
const SHOW_COUNTER_THRESHOLD = 3800;
const SCROLL_BOTTOM_THRESHOLD_PX = 40;
const TOAST_AUTO_CLEAR_MS = 4500;

interface ChatTabProps {
  matchId: string;
  roomTitle?: string;
  token: string | null;
  currentUser?: { id: string; name: string } | null;
  messages: ChatMessage[];
  connection?: ConnectionStatus;
  reconnectAttempt?: number;
  onRequestAuth: () => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export function ChatTab({
  matchId,
  roomTitle = 'Live stream chat',
  token,
  currentUser = null,
  messages,
  connection = 'live',
  reconnectAttempt = 0,
  onRequestAuth,
}: ChatTabProps) {
  const [text, setText] = useState('');
  const [pending, setPending] = useState<PendingChatMessage[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  const displayMessages = useMemo(
    () => mergeChatMessages(messages, pending, MAX_RENDERED_CHAT_MESSAGES),
    [messages, pending],
  );

  // Drop optimistic entries as soon as their confirmed message.id arrives via WebSocket.
  useEffect(() => {
    if (pending.length === 0) return;
    const confirmedIds = new Set(messages.map((m) => m.id));
    setPending((prev) => {
      const next = prev.filter((item) => !(item.confirmedId && confirmedIds.has(item.confirmedId)));
      return next.length === prev.length ? prev : next;
    });
  }, [messages, pending.length]);

  const activeChatters = useMemo(() => {
    const ids = new Set<string>();
    for (const msg of displayMessages) {
      ids.add(msg.userId);
    }
    return ids.size;
  }, [displayMessages]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, TOAST_AUTO_CLEAR_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Auto-scroll to bottom on new messages only when the user is pinned near the bottom.
  useEffect(() => {
    if (!isAtBottom) return;
    const el = feedRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [displayMessages, isAtBottom]);

  function handleScroll() {
    const el = feedRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsAtBottom(distanceFromBottom <= SCROLL_BOTTOM_THRESHOLD_PX);
  }

  function jumpToLatest() {
    const el = feedRef.current;
    setIsAtBottom(true);
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_CHAT_LEN) return;

    const clientId = `pending-${Date.now()}-${++seqRef.current}`;
    const optimistic: PendingChatMessage | null = currentUser
      ? {
          clientId,
          userId: currentUser.id,
          userName: currentUser.name,
          text: trimmed,
          createdAt: new Date().toISOString(),
        }
      : null;

    if (optimistic) {
      setPending((prev) => [...prev, optimistic]);
      setIsAtBottom(true);
    }
    setText('');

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
        if (optimistic) {
          setPending((prev) => prev.filter((item) => item.clientId !== clientId));
        }
        // Restore text if the user hasn't started typing a replacement yet.
        setText((curr) => (curr.length === 0 ? trimmed : curr));

        const errBody = (await res.json().catch(() => ({ error: 'Request failed' }))) as ErrorResponse;
        if (res.status === 429) {
          showToast('Slow down — max 5 messages per 10s');
        } else if (res.status === 422) {
          showToast(errBody.error || 'Message blocked by moderation');
        } else {
          showToast(errBody.error || `Could not send message (HTTP ${res.status})`);
        }
        return;
      }

      const body = (await res.json().catch(() => null)) as ChatResponse | null;
      const confirmedId = body?.message?.id;
      if (optimistic && confirmedId) {
        // Attach confirmedId so the entry deduplicates seamlessly once WS echoes the same id.
        setPending((prev) =>
          prev.map((item) =>
            item.clientId === clientId ? { ...item, confirmedId } : item,
          ),
        );
      } else if (optimistic) {
        setPending((prev) => prev.filter((item) => item.clientId !== clientId));
      }
    } catch {
      if (optimistic) {
        setPending((prev) => prev.filter((item) => item.clientId !== clientId));
      }
      setText((curr) => (curr.length === 0 ? trimmed : curr));
      showToast('Network error while sending message.');
    }
  }

  const isDisconnected = connection === 'reconnecting' || connection === 'error';
  const showCounter = text.length > SHOW_COUNTER_THRESHOLD;
  const remaining = MAX_CHAT_LEN - text.length;

  return (
    <section id="panel-chat" role="tabpanel" aria-labelledby="tab-chat" className="chat-shell">
      <header className="chat-header">
        <h2 className="chat-header-title">{roomTitle}</h2>
        <div
          className="chat-header-meta"
          aria-label={`${activeChatters} active chatters, ${isDisconnected ? 'reconnecting' : 'live'}`}
        >
          <span
            className={isDisconnected ? 'chat-live-dot is-offline' : 'chat-live-dot'}
            aria-hidden="true"
          />
          <span>{activeChatters} active</span>
        </div>
      </header>

      {isDisconnected && (
        <div className="chat-status-banner" role="status" aria-live="polite">
          {connection === 'reconnecting'
            ? `Reconnecting to live chat… (attempt ${reconnectAttempt})`
            : 'Disconnected from live chat — retrying…'}
        </div>
      )}

      <div
        ref={feedRef}
        className="chat-feed"
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {displayMessages.length === 0 ? (
          <p className="chat-empty">No messages yet. Be the first to say something!</p>
        ) : (
          displayMessages.map((msg) => (
            <div key={msg.id} className={msg.pending ? 'chat-row is-pending' : 'chat-row'}>
              <span className="chat-timestamp">{formatTime(msg.createdAt)}</span>
              <span
                className="chat-username"
                style={{ color: getUserColor(msg.userName) }}
              >
                {msg.userName}:{' '}
              </span>
              <span className="chat-body">{msg.text}</span>
            </div>
          ))
        )}
      </div>

      {!isAtBottom && (
        <button
          type="button"
          className="chat-pause-pill"
          onClick={jumpToLatest}
        >
          Chat paused · Jump to latest ↓
        </button>
      )}

      {toast && (
        <div className="chat-toast" role="alert">
          <span>{toast}</span>
          <button
            type="button"
            className="chat-toast-close"
            aria-label="Dismiss error"
            onClick={() => setToast(null)}
          >
            ✕
          </button>
        </div>
      )}

      <footer className="chat-composer">
        {!token ? (
          <div className="chat-guest-bar">
            <span>Sign in to join the live chat</span>
            <button type="button" className="chat-signin-btn" onClick={onRequestAuth}>
              Sign in
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="chat-composer-form">
            <div className="chat-composer-input-wrap">
              <label className="sr-only" htmlFor="chat-input">
                Chat message
              </label>
              <input
                id="chat-input"
                type="text"
                className={showCounter ? 'chat-composer-input has-counter' : 'chat-composer-input'}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Send a message"
                maxLength={MAX_CHAT_LEN}
                autoComplete="off"
              />
              {showCounter && (
                <span
                  className={remaining <= 15 ? 'chat-remaining is-low' : 'chat-remaining'}
                  aria-live="polite"
                >
                  {remaining}
                </span>
              )}
            </div>
            <button
              type="submit"
              className="chat-send-btn"
              disabled={text.trim().length === 0}
            >
              Send
            </button>
          </form>
        )}
      </footer>
    </section>
  );
}
