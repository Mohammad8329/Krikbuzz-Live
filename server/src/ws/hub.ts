import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  WsBallMessage,
  WsChatMessage,
  WsLeaderboardMessage,
  WsServerMessage,
} from '@krikbuzz/shared';
import type { ChatRepository } from '../repositories/chatRepository.js';
import type { MatchRepository } from '../repositories/matchRepository.js';
import type { PredictionRepository } from '../repositories/predictionRepository.js';

interface ClientState {
  socket: WebSocket;
  matchId: string;
  buffering: boolean;
  buffer: WsBallMessage[];
  lastSentSeq: number;
  alive: boolean;
  closed: boolean;
}

export interface WsHubOptions {
  server: HttpServer;
  matchRepository: MatchRepository;
  chatRepository?: ChatRepository;
  predictionRepository?: PredictionRepository;
  heartbeatMs?: number;
}

export interface WsHub {
  broadcastBall(ball: BallRecord, producedAt?: number): void;
  broadcastChat(message: ChatMessage): void;
  broadcastLeaderboard(matchId: string, leaderboard: LeaderboardEntry[]): void;
  getClientCount(matchId?: string): number;
  close(): Promise<void>;
}

function parseSinceParam(raw: string | null): number | null {
  if (raw === null || raw === '') {
    return 0;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    return null;
  }
  return value;
}

function toBallMessage(ball: BallRecord, producedAt?: number): WsBallMessage {
  return {
    type: 'ball',
    matchId: ball.matchId,
    seq: ball.seq,
    ball,
    ...(producedAt !== undefined ? { producedAt } : {}),
  };
}

function sendBall(client: ClientState, message: WsBallMessage): void {
  if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
    return;
  }
  if (message.seq <= client.lastSentSeq) {
    return;
  }
  client.lastSentSeq = message.seq;
  client.socket.send(JSON.stringify(message));
}

function sendRaw(client: ClientState, message: WsServerMessage): void {
  if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
    return;
  }
  client.socket.send(JSON.stringify(message));
}

export function createWsHub(options: WsHubOptions): WsHub {
  const { server, matchRepository, chatRepository, predictionRepository } = options;
  const heartbeatMs = options.heartbeatMs ?? 30_000;

  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientsByMatch = new Map<string, Set<ClientState>>();

  function addClient(client: ClientState): void {
    let group = clientsByMatch.get(client.matchId);
    if (!group) {
      group = new Set();
      clientsByMatch.set(client.matchId, group);
    }
    group.add(client);
  }

  function removeClient(client: ClientState): void {
    client.closed = true;
    client.buffer = [];
    const group = clientsByMatch.get(client.matchId);
    if (!group) {
      return;
    }
    group.delete(client);
    if (group.size === 0) {
      clientsByMatch.delete(client.matchId);
    }
  }

  function broadcastEvent(matchId: string, message: WsChatMessage | WsLeaderboardMessage): void {
    const group = clientsByMatch.get(matchId);
    if (!group || group.size === 0) {
      return;
    }
    for (const client of group) {
      sendRaw(client, message);
    }
  }

  const heartbeatTimer = setInterval(() => {
    for (const group of clientsByMatch.values()) {
      for (const client of group) {
        if (!client.alive) {
          client.socket.terminate();
          removeClient(client);
          continue;
        }
        client.alive = false;
        if (client.socket.readyState === WebSocket.OPEN) {
          client.socket.ping();
        }
      }
    }
  }, heartbeatMs);
  heartbeatTimer.unref?.();

  wss.on('connection', (socket: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const matchId = (url.searchParams.get('matchId') ?? '').trim();
    const since = parseSinceParam(url.searchParams.get('since'));

    if (!matchId) {
      socket.close(1008, 'Missing matchId query parameter');
      return;
    }
    if (since === null) {
      socket.close(1008, 'Invalid since query parameter');
      return;
    }

    // Step 1: Subscribe immediately and buffer any live balls arriving during replay.
    const client: ClientState = {
      socket,
      matchId,
      buffering: true,
      buffer: [],
      lastSentSeq: since,
      alive: true,
      closed: false,
    };
    addClient(client);

    socket.on('pong', () => {
      client.alive = true;
    });
    socket.on('close', () => {
      removeClient(client);
    });
    socket.on('error', () => {
      removeClient(client);
    });

    void (async () => {
      try {
        const match = await matchRepository.findMatchById(matchId);
        if (!match) {
          removeClient(client);
          if (socket.readyState === WebSocket.OPEN) {
            socket.close(1008, 'Match not found');
          }
          return;
        }

        // Step 2: Query missed balls with seq > since and send in ascending order.
        const replayBalls = await matchRepository.getBallsSince(matchId, since);
        if (client.closed) {
          return;
        }
        for (const ball of replayBalls) {
          sendBall(client, toBallMessage(ball));
        }

        // Step 3: Flush buffered live balls, skipping any seq already sent.
        const buffered = client.buffer.sort((a, b) => a.seq - b.seq);
        client.buffer = [];
        for (const message of buffered) {
          sendBall(client, message);
        }
        client.buffering = false;

        // Optional initial snapshots for chat and leaderboard (do not affect ball seq replay).
        if (chatRepository && !client.closed) {
          const recentChat = await chatRepository.listRecent(matchId, 30);
          for (const chatMsg of recentChat) {
            sendRaw(client, { type: 'chat', matchId, message: chatMsg });
          }
        }
        if (predictionRepository && !client.closed) {
          const leaderboard = await predictionRepository.getLeaderboard(matchId);
          sendRaw(client, { type: 'leaderboard', matchId, leaderboard });
        }
      } catch (err) {
        console.error(`WebSocket replay failed for match "${matchId}":`, err);
        removeClient(client);
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1011, 'Replay failed');
        }
      }
    })();
  });

  return {
    broadcastBall(ball: BallRecord, producedAt: number = Date.now()): void {
      const group = clientsByMatch.get(ball.matchId);
      if (!group || group.size === 0) {
        return;
      }

      const message = toBallMessage(ball, producedAt);
      for (const client of group) {
        if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
          continue;
        }
        if (client.buffering) {
          client.buffer.push(message);
        } else {
          sendBall(client, message);
        }
      }
    },

    broadcastChat(message: ChatMessage): void {
      broadcastEvent(message.matchId, { type: 'chat', matchId: message.matchId, message });
    },

    broadcastLeaderboard(matchId: string, leaderboard: LeaderboardEntry[]): void {
      broadcastEvent(matchId, { type: 'leaderboard', matchId, leaderboard });
    },

    getClientCount(matchId?: string): number {
      if (matchId !== undefined) {
        return clientsByMatch.get(matchId)?.size ?? 0;
      }
      let total = 0;
      for (const group of clientsByMatch.values()) {
        total += group.size;
      }
      return total;
    },

    close(): Promise<void> {
      clearInterval(heartbeatTimer);
      for (const group of clientsByMatch.values()) {
        for (const client of group) {
          client.closed = true;
          client.socket.terminate();
        }
      }
      clientsByMatch.clear();
      return new Promise((resolve) => {
        wss.close(() => resolve());
      });
    },
  };
}
