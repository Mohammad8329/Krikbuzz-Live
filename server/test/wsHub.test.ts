import { createServer, type Server as HttpServer } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { BallRecord, MatchStatus, WsBallMessage } from '@krikbuzz/shared';
import { DEMO_MATCH_ID, DEMO_MATCH_PLAYERS, DEMO_MATCH_TEAMS } from '../src/domain/demoMatch.js';
import type { MatchRepository, StoredMatch } from '../src/repositories/matchRepository.js';
import { createWsHub, type WsHub } from '../src/ws/hub.js';

function makeBall(seq: number, cycle = 1): BallRecord {
  return {
    matchId: DEMO_MATCH_ID,
    seq,
    cycle,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    ball: ((seq - 1) % 6) + 1,
    batter: 'R. Sharma',
    bowler: 'M. Siraj',
    runsBat: seq % 4 === 0 ? 4 : 1,
    extras: 0,
    extraType: null,
    wicket: false,
    legal: true,
  };
}

function createFakeMatchRepo(
  initialBalls: BallRecord[] = [],
  onGetBallsSince?: (since: number) => Promise<void>,
): { repo: MatchRepository; balls: BallRecord[] } {
  const matches = new Map<string, StoredMatch>([
    [
      DEMO_MATCH_ID,
      {
        id: DEMO_MATCH_ID,
        teams: DEMO_MATCH_TEAMS,
        players: DEMO_MATCH_PLAYERS,
        status: 'live',
        cycle: 1,
      },
    ],
  ]);
  const balls = [...initialBalls];

  const repo: MatchRepository = {
    async ensureDemoMatch() {
      return matches.get(DEMO_MATCH_ID)!;
    },
    async listMatches() {
      return [...matches.values()];
    },
    async findMatchById(id: string) {
      return matches.get(id) ?? null;
    },
    async getLastSeq(matchId: string) {
      return balls
        .filter((b) => b.matchId === matchId)
        .reduce((max, b) => (b.seq > max ? b.seq : max), 0);
    },
    async getBallsSince(matchId: string, since: number) {
      if (onGetBallsSince) {
        await onGetBallsSince(since);
      }
      return balls
        .filter((b) => b.matchId === matchId && b.seq > since)
        .sort((a, b) => a.seq - b.seq);
    },
    async getBallsForCycle(matchId: string, cycle: number) {
      return balls
        .filter((b) => b.matchId === matchId && b.cycle === cycle)
        .sort((a, b) => a.seq - b.seq);
    },
    async insertBall(ball: BallRecord) {
      balls.push(ball);
      return ball;
    },
    async updateMatchState(matchId: string, cycle: number, status: MatchStatus) {
      const m = matches.get(matchId);
      if (m) matches.set(matchId, { ...m, cycle, status });
    },
    async pruneOldCycles() {
      return 0;
    },
  };

  return { repo, balls };
}

function collectMessages(ws: WebSocket, count: number): Promise<WsBallMessage[]> {
  return new Promise((resolve, reject) => {
    const out: WsBallMessage[] = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${count} messages; got ${out.length}`));
    }, 3000);

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as WsBallMessage;
      out.push(parsed);
      if (out.length === count) {
        clearTimeout(timer);
        resolve(out);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForClose(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    ws.on('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    });
  });
}

describe('WebSocket hub', () => {
  let server: HttpServer;
  let hub: WsHub;
  let port: number;

  async function startServer(repo: MatchRepository): Promise<void> {
    server = createServer();
    hub = createWsHub({ server, matchRepository: repo, heartbeatMs: 60_000 });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Expected TCP address');
    }
    port = addr.port;
  }

  beforeEach(() => {
    // Servers are started per test so replay timing can be controlled.
  });

  afterEach(async () => {
    await hub?.close();
    await new Promise<void>((resolve) => {
      if (!server?.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
    });
  });

  it('replays missed balls in order and then streams live balls', async () => {
    const { repo, balls } = createFakeMatchRepo([makeBall(1), makeBall(2)]);
    await startServer(repo);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const receivedPromise = collectMessages(ws, 3);

    await new Promise<void>((resolve) => ws.on('open', () => resolve()));
    // Wait briefly so replay completes, then broadcast live ball 3.
    await new Promise((resolve) => setTimeout(resolve, 40));
    const liveBall = makeBall(3);
    balls.push(liveBall);
    hub.broadcastBall(liveBall, Date.now());

    const messages = await receivedPromise;
    expect(messages.every((m) => m.type === 'ball')).toBe(true);
    expect(messages.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(typeof messages[2]?.producedAt).toBe('number');
    ws.close();
  });

  it('buffers live balls during replay and deduplicates overlapping seq without gaps', async () => {
    let releaseReplay!: () => void;
    let replayStarted!: () => void;
    const replayStartedPromise = new Promise<void>((resolve) => {
      replayStarted = resolve;
    });
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });

    const { repo, balls } = createFakeMatchRepo([makeBall(1), makeBall(2)], async () => {
      replayStarted();
      await replayGate;
    });
    await startServer(repo);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const receivedPromise = collectMessages(ws, 3);

    await replayStartedPromise;
    // Broadcast overlapping seq 2 AND new seq 3 while replay query is paused.
    hub.broadcastBall(makeBall(2));
    const ball3 = makeBall(3);
    balls.push(ball3);
    hub.broadcastBall(ball3);

    releaseReplay();

    const messages = await receivedPromise;
    expect(messages.map((m) => m.seq)).toEqual([1, 2, 3]);
    ws.close();
  });

  it('supports reconnect from last seq with zero gaps and zero duplicates', async () => {
    const { repo, balls } = createFakeMatchRepo([makeBall(1), makeBall(2)]);
    await startServer(repo);

    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const first = await collectMessages(ws1, 2);
    expect(first.map((m) => m.seq)).toEqual([1, 2]);
    const lastSeq = first[first.length - 1]!.seq;
    ws1.close();

    // Balls 3 and 4 happen while client is offline.
    balls.push(makeBall(3), makeBall(4));

    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${lastSeq}`);
    const missedAndLivePromise = collectMessages(ws2, 3);
    await new Promise((resolve) => setTimeout(resolve, 40));
    balls.push(makeBall(5));
    hub.broadcastBall(makeBall(5));

    const rest = await missedAndLivePromise;
    expect(rest.map((m) => m.seq)).toEqual([3, 4, 5]);
    ws2.close();
  });

  it('closes invalid connections with policy violation code 1008', async () => {
    const { repo } = createFakeMatchRepo();
    await startServer(repo);

    const noMatch = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    expect((await waitForClose(noMatch)).code).toBe(1008);

    const badSince = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=-1`);
    expect((await waitForClose(badSince)).code).toBe(1008);

    const unknownMatch = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=missing&since=0`);
    expect((await waitForClose(unknownMatch)).code).toBe(1008);
  });
});
