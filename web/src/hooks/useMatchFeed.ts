import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeScoreboard,
  type ChatMessage,
  type InningsSummary,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type MatchesResponse,
  type MatchStatus,
  type MatchSummary,
  type Scoreboard,
  type WsServerMessage,
} from '@krikbuzz/shared';
import {
  applyBall,
  computeReconnectDelayMs,
  createEmptyBallStreamState,
  type BallStreamState,
} from '../lib/ballStream';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'error';

export interface BallCommentary {
  text: string;
  isAi: boolean;
}

export interface MatchFeedResult {
  match: MatchSummary | null;
  loading: boolean;
  error: string | null;
  connection: ConnectionStatus;
  reconnectAttempt: number;
  stream: BallStreamState;
  scoreboard: Scoreboard | null;
  commentaryBySeq: Record<number, BallCommentary>;
  chatMessages: ChatMessage[];
  leaderboard: LeaderboardEntry[];
  latestSummary: InningsSummary | null;
  setMatchStatus: (status: MatchStatus) => void;
  retryNow: () => void;
}

const MAX_CHAT_ITEMS = 200;
const SNAPSHOT_STORAGE_KEY = 'krikbuzz_offline_snapshot';

function readOfflineSnapshot(): MatchSummary | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as MatchSummary) : null;
  } catch {
    return null;
  }
}

function saveOfflineSnapshot(match: MatchSummary): void {
  try {
    localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(match));
  } catch {
    // Ignore storage quota errors.
  }
}

function buildWsUrl(matchId: string, since: number): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export function useMatchFeed(matchId: string): MatchFeedResult {
  const [match, setMatch] = useState<MatchSummary | null>(readOfflineSnapshot);
  const [loading, setLoading] = useState(() => readOfflineSnapshot() === null);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>('connecting');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [stream, setStream] = useState<BallStreamState>(createEmptyBallStreamState);
  const [commentaryBySeq, setCommentaryBySeq] = useState<Record<number, BallCommentary>>({});
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [latestSummary, setLatestSummary] = useState<InningsSummary | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const streamRef = useRef<BallStreamState>(createEmptyBallStreamState());
  const seenChatIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      fetch('/api/matches').then(async (res) => {
        if (!res.ok) {
          throw new Error(`Could not load matches (HTTP ${res.status})`);
        }
        return (await res.json()) as MatchesResponse;
      }),
      fetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`)
        .then(async (res) => (res.ok ? ((await res.json()) as LeaderboardResponse) : null))
        .catch(() => null),
    ])
      .then(([matchesData, boardData]) => {
        const found =
          matchesData.matches.find((m) => m.id === matchId) ?? matchesData.matches[0] ?? null;
        if (!active) return;
        if (!found) {
          setError('No live match found.');
          setLoading(false);
          return;
        }
        setMatch(found);
        saveOfflineSnapshot(found);
        if (boardData) {
          setLeaderboard(boardData.leaderboard);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to reach match server.');
        setLoading(false);
        setConnection('error');
      });

    return () => {
      active = false;
    };
  }, [matchId, retryTick]);

  useEffect(() => {
    if (!match) return;

    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    function clearTimer() {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    function scheduleReconnect() {
      if (disposed) return;
      clearTimer();
      attempt += 1;
      setReconnectAttempt(attempt);
      setConnection('reconnecting');
      const delay = computeReconnectDelayMs(attempt - 1);
      reconnectTimer = window.setTimeout(connect, delay);
    }

    function connect() {
      if (disposed) return;
      clearTimer();

      const since = streamRef.current.lastSeq;
      setConnection(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(buildWsUrl(match!.id, since));
      socket = ws;

      ws.onopen = () => {
        if (disposed || socket !== ws) return;
        attempt = 0;
        setReconnectAttempt(0);
        setConnection('live');
        setError(null);
      };

      ws.onmessage = (event) => {
        if (disposed || socket !== ws) return;
        let parsed: WsServerMessage;
        try {
          parsed = JSON.parse(String(event.data)) as WsServerMessage;
        } catch {
          return;
        }

        if (parsed.type === 'ball') {
          const result = applyBall(streamRef.current, parsed.ball);
          if (result.status === 'duplicate') {
            return;
          }
          if (result.status === 'gap') {
            // Force immediate reconnect from last consecutive seq to fill the gap.
            ws.close();
            return;
          }
          streamRef.current = result.state;
          setStream(result.state);
          return;
        }

        if (parsed.type === 'commentary') {
          setCommentaryBySeq((prev) => ({
            ...prev,
            [parsed.seq]: { text: parsed.text, isAi: parsed.isAi },
          }));
          return;
        }

        if (parsed.type === 'chat') {
          if (seenChatIdsRef.current.has(parsed.message.id)) {
            return;
          }
          seenChatIdsRef.current.add(parsed.message.id);
          setChatMessages((prev) => [...prev, parsed.message].slice(-MAX_CHAT_ITEMS));
          return;
        }

        if (parsed.type === 'leaderboard') {
          setLeaderboard(parsed.leaderboard);
          return;
        }

        if (parsed.type === 'summary') {
          setLatestSummary(parsed.summary);
        }
      };

      ws.onclose = () => {
        if (disposed || socket !== ws) return;
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (disposed || socket !== ws) return;
        ws.close();
      };
    }

    function handleOnline() {
      if (disposed) return;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        attempt = 0;
        connect();
      }
    }

    window.addEventListener('online', handleOnline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      clearTimer();
      socket?.close();
    };
  }, [match]);

  const scoreboard = useMemo(() => {
    if (!match) return null;
    if (stream.cycleBalls.length === 0) {
      return match.scoreboard;
    }
    const computed = computeScoreboard(stream.cycleBalls, match.teams, stream.currentCycle);
    return computed;
  }, [match, stream]);

  useEffect(() => {
    if (match && scoreboard) {
      saveOfflineSnapshot({
        ...match,
        cycle: scoreboard.cycle,
        lastSeq: stream.lastSeq || match.lastSeq,
        scoreboard,
      });
    }
  }, [match, scoreboard, stream.lastSeq]);

  return {
    match,
    loading,
    error,
    connection,
    reconnectAttempt,
    stream,
    scoreboard,
    commentaryBySeq,
    chatMessages,
    leaderboard,
    latestSummary,
    setMatchStatus: (status: MatchStatus) => {
      setMatch((prev) => (prev ? { ...prev, status } : prev));
    },
    retryNow: () => setRetryTick((t) => t + 1),
  };
}
