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

async function fetchLatestSeq(baseUrl: string, matchId: string): Promise<number> {
  const res = await fetch(`${toHttpBase(baseUrl)}/api/matches`);
  if (!res.ok) {
    throw new Error(`Failed to fetch /api/matches (HTTP ${res.status})`);
  }
  const body = (await res.json()) as { matches: Array<{ id: string; lastSeq: number }> };
  const match = body.matches.find((m) => m.id === matchId);
  if (!match) {
    throw new Error(`Match "${matchId}" not found on server`);
  }
  return match.lastSeq;
}

interface ClientStats {
  connected: boolean;
  received: number;
  duplicates: number;
  gaps: number;
  errors: number;
  lastSeq: number;
  seen: Set<number>;
  latenciesMs: number[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const since =
    args.since !== undefined ? args.since : await fetchLatestSeq(args.url, args.matchId);
  const wsUrl = `${toWsBase(args.url)}/ws?matchId=${encodeURIComponent(args.matchId)}&since=${since}`;

  console.log(
    `Load test: ${args.clients} clients -> ${wsUrl} for ${args.durationSec}s`,
  );

  const stats: ClientStats[] = [];
  const sockets: WebSocket[] = [];

  for (let i = 0; i < args.clients; i++) {
    const client: ClientStats = {
      connected: false,
      received: 0,
      duplicates: 0,
      gaps: 0,
      errors: 0,
      lastSeq: since,
      seen: new Set<number>(),
      latenciesMs: [],
    };
    stats.push(client);

    const ws = new WebSocket(wsUrl);
    sockets.push(ws);

    ws.on('open', () => {
      client.connected = true;
    });

    ws.on('message', (data) => {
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
        const latency = Math.max(0, Date.now() - msg.producedAt);
        client.latenciesMs.push(latency);
      }
    });

    ws.on('error', () => {
      client.errors += 1;
    });
  }

  await new Promise((resolve) => setTimeout(resolve, args.durationSec * 1000));

  for (const ws of sockets) {
    ws.close();
  }
  await new Promise((resolve) => setTimeout(resolve, 250));

  const connectedCount = stats.filter((s) => s.connected).length;
  const totalReceived = stats.reduce((sum, s) => sum + s.received, 0);
  const totalDuplicates = stats.reduce((sum, s) => sum + s.duplicates, 0);
  const totalGaps = stats.reduce((sum, s) => sum + s.gaps, 0);
  const totalErrors = stats.reduce((sum, s) => sum + s.errors, 0);
  const allLatencies = stats.flatMap((s) => s.latenciesMs).sort((a, b) => a - b);

  const avgLatency =
    allLatencies.length > 0
      ? Math.round(allLatencies.reduce((sum, v) => sum + v, 0) / allLatencies.length)
      : 0;
  const p95Latency = percentile(allLatencies, 95);
  const maxLatency = allLatencies.length > 0 ? allLatencies[allLatencies.length - 1]! : 0;

  console.log('\n--- Load Test Summary ---');
  console.log(`Connected clients : ${connectedCount}/${args.clients}`);
  console.log(`Total balls recv  : ${totalReceived}`);
  console.log(`Total gaps        : ${totalGaps}`);
  console.log(`Total duplicates  : ${totalDuplicates}`);
  console.log(`Socket errors     : ${totalErrors}`);
  console.log(`Latency samples   : ${allLatencies.length}`);
  console.log(`Avg latency (ms)  : ${avgLatency}`);
  console.log(`P95 latency (ms)  : ${p95Latency}`);
  console.log(`Max latency (ms)  : ${maxLatency}`);

  const passed =
    connectedCount === args.clients &&
    totalGaps === 0 &&
    totalDuplicates === 0 &&
    totalErrors === 0 &&
    totalReceived > 0 &&
    maxLatency < 1000;

  console.log(`Result            : ${passed ? 'PASS' : 'FAIL'}`);
  if (!passed) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
