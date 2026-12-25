import { createServer, type Server as HttpServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { BallRecord, WsServerMessage } from '@krikbuzz/shared';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import { createLocalEventBus } from '../src/services/pubsub.js';
import { createWsHub, type WsHub } from '../src/ws/hub.js';

function makeRepo(): MatchRepository {
  const match: StoredMatch = {
    id: DEMO_MATCH_ID,
    teams: DEMO_MATCH_TEAMS,
    players: DEMO_MATCH_PLAYERS,
    status: 'live',
    cycle: 1,
  };
  return {
    async ensureDemoMatch() {
      return match;
    },
    async listMatches() {
      return [match];
    },
    async findMatchById(id) {
      return id === DEMO_MATCH_ID ? match : null;
    },
    async getLastSeq() {
      return 0;
    },
    async getBallsSince() {
      return [];
    },
    async getBallsForCycle() {
      return [];
    },
    async insertBall(b) {
      return b;
    },
    async updateMatchState() {},
    async pruneOldCycles() {
      return 0;
    },
  };
}

async function listen(server: HttpServer): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Expected port');
  return addr.port;
}

describe('multi-instance pub/sub fan-out', () => {
  const hubs: WsHub[] = [];
  const servers: HttpServer[] = [];

  afterEach(async () => {
    for (const h of hubs) await h.close();
    hubs.length = 0;
    for (const s of servers) {
      if (s.listening) {
        await new Promise<void>((resolve) => s.close(() => resolve()));
      }
    }
    servers.length = 0;
  });

  it('delivers ball, commentary, chat, leaderboard, and summary produced on instance A to a client on instance B', async () => {
    const bus = createLocalEventBus();
    const repo = makeRepo();

    const serverA = createServer();
    const serverB = createServer();
    servers.push(serverA, serverB);

    const hubA = createWsHub({ server: serverA, matchRepository: repo, heartbeatMs: 60_000 });
    const hubB = createWsHub({ server: serverB, matchRepository: repo, heartbeatMs: 60_000 });
    hubs.push(hubA, hubB);

    for (const hub of [hubA, hubB]) {
      await bus.subscribe((event) => {
        if (event.type === 'ball') hub.broadcastBall(event.ball, event.producedAt);
        else if (event.type === 'commentary') hub.broadcastCommentary(event);
        else if (event.type === 'chat') hub.broadcastChat(event.message);
        else if (event.type === 'leaderboard')
          hub.broadcastLeaderboard(event.matchId, event.leaderboard);
        else if (event.type === 'summary') hub.broadcastSummary(event.summary);
      });
    }

    await listen(serverA);
    const portB = await listen(serverB);

    const clientB = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=0`);
    const received: WsServerMessage[] = [];
    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for 5 events')), 3000);
      clientB.on('message', (data) => {
        received.push(JSON.parse(data.toString()) as WsServerMessage);
        if (received.length === 5) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    await new Promise<void>((resolve) => clientB.on('open', () => resolve()));
    await new Promise((resolve) => setTimeout(resolve, 30));

    const ball: BallRecord = {
      matchId: DEMO_MATCH_ID,
      seq: 1,
      cycle: 1,
      innings: 1,
      over: 1,
      ball: 1,
      batter: 'R. Sharma',
      bowler: 'M. Siraj',
      runsBat: 4,
      extras: 0,
      extraType: null,
      wicket: false,
      legal: true,
    };

    // Events originate from instance A and flow via the shared EventBus to instance B.
    await bus.publish({ type: 'ball', matchId: DEMO_MATCH_ID, seq: 1, ball, producedAt: Date.now() });
    await bus.publish({
      type: 'commentary',
      matchId: DEMO_MATCH_ID,
      seq: 1,
      text: 'FOUR! Driven cleanly.',
      isAi: true,
    });
    await bus.publish({
      type: 'chat',
      matchId: DEMO_MATCH_ID,
      message: {
        id: 'c1',
        matchId: DEMO_MATCH_ID,
        userId: 'u1',
        userName: 'Asha',
        text: 'What a shot!',
        createdAt: new Date().toISOString(),
      },
    });
    await bus.publish({
      type: 'leaderboard',
      matchId: DEMO_MATCH_ID,
      leaderboard: [{ rank: 1, userId: 'u1', name: 'Asha', points: 10, predictions: 1 }],
    });
    await bus.publish({
      type: 'summary',
      matchId: DEMO_MATCH_ID,
      summary: {
        matchId: DEMO_MATCH_ID,
        cycle: 1,
        innings: 1,
        title: 'Innings 1 Summary',
        highlights: ['H1', 'H2', 'H3'],
      },
    });

    await done;
    expect(received.map((m) => m.type)).toEqual([
      'ball',
      'commentary',
      'chat',
      'leaderboard',
      'summary',
    ]);
    clientB.close();
    await bus.close();
  });
});
