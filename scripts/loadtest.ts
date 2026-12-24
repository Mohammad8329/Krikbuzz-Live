import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';

interface Args {
  url: string;
  matchId: string;
  clients: number;
  durationSec: number;
  since?: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    url: 'http://localhost:3000',
    matchId: 'demo',
    clients: 50,
    durationSec: 15,
  };

  for (const raw of argv) {
    const [key, value] = raw.split('=');
    if (!key || value === undefined) continue;
    if (key === '--url') args.url = value.replace(/\/+$/, '');
    else if (key === '--matchId') args.matchId = value;
    else if (key === '--clients') args.clients = Number(value);
    else if (key === '--duration') args.durationSec = Number(value);
    else if (key === '--since') args.since = Number(value);
  }

  if (!Number.isInteger(args.clients) || args.clients <= 0) {
    throw new Error('--clients must be a positive integer');
  }
  if (!Number.isFinite(args.durationSec) || args.durationSec <= 0) {
    throw new Error('--duration must be a positive number of seconds');
  }
  return args;
}

function toWsBase(httpOrWsUrl: string): string {
  if (httpOrWsUrl.startsWith('ws://') || httpOrWsUrl.startsWith('wss://')) {
    return httpOrWsUrl;
  }
  if (httpOrWsUrl.startsWith('https://')) {
    return `wss://${httpOrWsUrl.slice('https://'.length)}`;
  }
  if (httpOrWsUrl.startsWith('http://')) {
    return `ws://${httpOrWsUrl.slice('http://'.length)}`;
  }
  return `ws://${httpOrWsUrl}`;
}

function toHttpBase(httpOrWsUrl: string): string {
  if (httpOrWsUrl.startsWith('wss://')) {
    return `https://${httpOrWsUrl.slice('wss://'.length)}`;
  }
  if (httpOrWsUrl.startsWith('ws://')) {
    return `http://${httpOrWsUrl.slice('ws://'.length)}`;
  }
  if (httpOrWsUrl.startsWith('http://') || httpOrWsUrl.startsWith('https://')) {
    return httpOrWsUrl;
  }
  return `http://${httpOrWsUrl}`;
}

async function fetchLatestSeqAndSkew(
  baseUrl: string,
  matchId: string,
): Promise<{ lastSeq: number; estimatedSkewMs: number | null }> {
  const t0 = Date.now();
  const res = await fetch(`${toHttpBase(baseUrl)}/api/matches`);
  const t1 = Date.now();
  if (!res.ok) {
    throw new Error(`Failed to fetch /api/matches (HTTP ${res.status})`);
  }

  // HTTP Date header only has 1s resolution, so this is an approximate indicator of clock skew.
  const dateHeader = res.headers.get('date');
  const serverMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;
  const estimatedSkewMs = Number.isFinite(serverMs) ? Math.round((t0 + t1) / 2 - serverMs) : null;

  const body = (await res.json()) as { matches: Array<{ id: string; lastSeq: number }> };
  const match = body.matches.find((m) => m.id === matchId);
  if (!match) {
    throw new Error(`Match "${matchId}" not found on server`);
  }
  return { lastSeq: match.lastSeq, estimatedSkewMs };
}

interface ClientStats {
  connected: boolean;
  received: number;
  duplicates: number;
  gaps: number;
  errors: number;
  lastSeq: number;
  seen: Set<number>;
  rawLatenciesMs: number[];
  pingRttsMs: number[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)] ?? 0);
}

function summarize(values: number[]): { count: number; avg: number; p95: number; max: number } {
  if (values.length === 0) {
    return { count: 0, avg: 0, p95: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const avg = Math.round(sorted.reduce((sum, v) => sum + v, 0) / sorted.length);
  return {
    count: sorted.length,
    avg,
    p95: percentile(sorted, 95),
    max: Math.round(sorted[sorted.length - 1]!),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { lastSeq: serverLastSeq, estimatedSkewMs } = await fetchLatestSeqAndSkew(
    args.url,
    args.matchId,
  );
  const since = args.since !== undefined ? args.since : serverLastSeq;
  const wsUrl = `${toWsBase(args.url)}/ws?matchId=${encodeURIComponent(args.matchId)}&since=${since}`;

  console.log(`Load test: ${args.clients} clients -> ${wsUrl} for ${args.durationSec}s`);

  const stats: ClientStats[] = [];
  const sockets: WebSocket[] = [];
  const pingTimers: Array<ReturnType<typeof setInterval>> = [];
  // Track local arrival times per live seq (producedAt present) to compute server fan-out spread.
  const arrivalTimesBySeq = new Map<number, number[]>();

  for (let i = 0; i < args.clients; i++) {
    const client: ClientStats = {
      connected: false,
      received: 0,
      duplicates: 0,
      gaps: 0,
      errors: 0,
      lastSeq: since,
      seen: new Set<number>(),
      rawLatenciesMs: [],
      pingRttsMs: [],
    };
    stats.push(client);

    const ws = new WebSocket(wsUrl);
    sockets.push(ws);

    const pendingPings = new Map<string, number>();
    let pingCounter = 0;

    const sendPing = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const id = String(++pingCounter);
      pendingPings.set(id, performance.now());
      ws.ping(id);
    };

    ws.on('open', () => {
      client.connected = true;
      sendPing();
      const timer = setInterval(sendPing, 5000);
      pingTimers.push(timer);
    });

    ws.on('pong', (payload) => {
      const id = payload.toString();
      const sentAt = pendingPings.get(id);
      if (sentAt !== undefined) {
        pendingPings.delete(id);
        client.pingRttsMs.push(performance.now() - sentAt);
      }
    });

    ws.on('message', (data) => {
      const arrivedAtPerf = performance.now();
      const arrivedAtWall = Date.now();

      let msg: { type?: string; seq?: number; producedAt?: number };
      try {
        msg = JSON.parse(data.toString()) as {
          type?: string;
          seq?: number;
          producedAt?: number;
        };
      } catch {
        client.errors += 1;
        return;
      }

      if (msg.type !== 'ball' || typeof msg.seq !== 'number') {
        return;
      }

      client.received += 1;
      if (client.seen.has(msg.seq)) {
        client.duplicates += 1;
        return;
      }
      client.seen.add(msg.seq);

      if (msg.seq > client.lastSeq + 1) {
        client.gaps += msg.seq - client.lastSeq - 1;
      }
      if (msg.seq > client.lastSeq) {
        client.lastSeq = msg.seq;
      }

      if (typeof msg.producedAt === 'number') {
        client.rawLatenciesMs.push(arrivedAtWall - msg.producedAt);
        let arrivals = arrivalTimesBySeq.get(msg.seq);
        if (!arrivals) {
          arrivals = [];
          arrivalTimesBySeq.set(msg.seq, arrivals);
        }
        arrivals.push(arrivedAtPerf);
      }
    });

    ws.on('error', () => {
      client.errors += 1;
    });
  }

  await new Promise((resolve) => setTimeout(resolve, args.durationSec * 1000));

  for (const timer of pingTimers) {
    clearInterval(timer);
  }
  for (const ws of sockets) {
    ws.close();
  }
  await new Promise((resolve) => setTimeout(resolve, 250));

  const connectedCount = stats.filter((s) => s.connected).length;
  const totalReceived = stats.reduce((sum, s) => sum + s.received, 0);
  const totalDuplicates = stats.reduce((sum, s) => sum + s.duplicates, 0);
  const totalGaps = stats.reduce((sum, s) => sum + s.gaps, 0);
  const totalErrors = stats.reduce((sum, s) => sum + s.errors, 0);

  const rawSummary = summarize(stats.flatMap((s) => s.rawLatenciesMs));
  const rttSummary = summarize(stats.flatMap((s) => s.pingRttsMs));
  const oneWayEstSummary = summarize(stats.flatMap((s) => s.pingRttsMs.map((rtt) => rtt / 2)));

  const fanoutSpreads: number[] = [];
  for (const arrivals of arrivalTimesBySeq.values()) {
    if (arrivals.length >= 2) {
      const min = Math.min(...arrivals);
      const max = Math.max(...arrivals);
      fanoutSpreads.push(max - min);
    }
  }
  const fanoutSummary = summarize(fanoutSpreads);

  console.log('\n--- Load Test Summary ---');
  console.log(`Connected clients       : ${connectedCount}/${args.clients}`);
  console.log(`Total balls recv        : ${totalReceived}`);
  console.log(`Total gaps              : ${totalGaps}`);
  console.log(`Total duplicates        : ${totalDuplicates}`);
  console.log(`Socket errors           : ${totalErrors}`);
  console.log('\n--- Skew-free Latency (local monotonic clock) ---');
  console.log(
    `WS ping RTT (ms)        : avg=${rttSummary.avg}, p95=${rttSummary.p95}, max=${rttSummary.max} (${rttSummary.count} samples)`,
  );
  console.log(
    `Est. one-way RTT/2 (ms) : avg=${oneWayEstSummary.avg}, p95=${oneWayEstSummary.p95}, max=${oneWayEstSummary.max}`,
  );
  console.log(
    `Fan-out spread/seq (ms) : avg=${fanoutSummary.avg}, p95=${fanoutSummary.p95}, max=${fanoutSummary.max} (${fanoutSummary.count} live balls)`,
  );
  console.log('\n--- Cross-clock Raw Diff (includes PC-vs-server skew) ---');
  console.log(
    `Raw wall-clock diff (ms): avg=${rawSummary.avg}, p95=${rawSummary.p95}, max=${rawSummary.max} (${rawSummary.count} samples)`,
  );
  if (estimatedSkewMs !== null) {
    console.log(`Est. clock skew (HTTP)  : ${estimatedSkewMs}ms (±500ms HTTP Date resolution)`);
  }

  // Use skew-free measurements for pass/fail: all clients connected, zero gaps/dups/errors,
  // and estimated one-way delivery latency + fan-out spread under 1000ms.
  const estMaxDeliveryMs = oneWayEstSummary.max + fanoutSummary.max;
  const passed =
    connectedCount === args.clients &&
    totalGaps === 0 &&
    totalDuplicates === 0 &&
    totalErrors === 0 &&
    totalReceived > 0 &&
    oneWayEstSummary.count > 0 &&
    estMaxDeliveryMs < 1000;

  console.log(`\nEst. max delivery (ms)  : ${estMaxDeliveryMs} (target < 1000)`);
  console.log(`Result                  : ${passed ? 'PASS' : 'FAIL'}`);
  if (!passed) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
