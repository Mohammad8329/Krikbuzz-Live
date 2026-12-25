import type pg from 'pg';

export const DEMO_SIMULATOR_LOCK_KEY = 420_042_001;

export interface LeaderClientLike {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  on?(event: 'error' | 'end', listener: () => void): unknown;
  release(destroy?: boolean | Error): void;
}

export interface LeaderPoolLike {
  connect(): Promise<LeaderClientLike>;
}

export interface LeaderElectionOptions {
  pool: LeaderPoolLike | pg.Pool;
  lockKey?: number;
  retryMs?: number;
  instanceId?: string;
  onBecomeLeader: () => void | Promise<void>;
  onLoseLeader: () => void | Promise<void>;
}

export interface LeaderElection {
  isLeader(): boolean;
  start(): Promise<boolean>;
  stop(): Promise<void>;
}

export function createLeaderElection(options: LeaderElectionOptions): LeaderElection {
  const lockKey = options.lockKey ?? DEMO_SIMULATOR_LOCK_KEY;
  const retryMs = options.retryMs ?? 5_000;
  const label = options.instanceId ?? 'instance';

  let client: LeaderClientLike | null = null;
  let leader = false;
  let stopped = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function clearRetry(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry(): void {
    if (stopped || leader || retryTimer !== null) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void tryAcquire();
    }, retryMs);
    retryTimer.unref?.();
  }

  function handleConnectionLost(): void {
    const wasLeader = leader;
    leader = false;
    const oldClient = client;
    client = null;
    try {
      oldClient?.release(true);
    } catch {
      // Ignore release errors on broken sockets.
    }
    if (wasLeader) {
      void Promise.resolve(options.onLoseLeader()).catch((err: unknown) => {
        console.error(`[leader:${label}] onLoseLeader error:`, err);
      });
    }
    scheduleRetry();
  }

  async function tryAcquire(): Promise<boolean> {
    if (stopped || leader) {
      return leader;
    }

    let candidate: LeaderClientLike | null = null;
    try {
      candidate = await options.pool.connect();
      const result = await candidate.query(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [lockKey],
      );
      const locked = Boolean(result.rows[0]?.locked);

      if (!locked) {
        candidate.release();
        scheduleRetry();
        return false;
      }

      if (stopped) {
        await candidate.query('SELECT pg_advisory_unlock($1)', [lockKey]).catch(() => undefined);
        candidate.release();
        return false;
      }

      client = candidate;
      leader = true;
      candidate.on?.('error', handleConnectionLost);
      candidate.on?.('end', handleConnectionLost);

      await options.onBecomeLeader();
      return true;
    } catch (err) {
      if (candidate && candidate !== client) {
        try {
          candidate.release(true);
        } catch {
          // Ignore cleanup errors.
        }
      }
      console.error(`[leader:${label}] failed to acquire advisory lock:`, err);
      scheduleRetry();
      return false;
    }
  }

  return {
    isLeader(): boolean {
      return leader;
    },

    async start(): Promise<boolean> {
      stopped = false;
      return tryAcquire();
    },

    async stop(): Promise<void> {
      stopped = true;
      clearRetry();

      const wasLeader = leader;
      leader = false;
      const activeClient = client;
      client = null;

      if (wasLeader) {
        await Promise.resolve(options.onLoseLeader()).catch((err: unknown) => {
          console.error(`[leader:${label}] onLoseLeader error during stop:`, err);
        });
      }

      if (activeClient) {
        try {
          await activeClient.query('SELECT pg_advisory_unlock($1)', [lockKey]);
        } catch {
          // Connection may already be closed; Postgres drops session advisory locks automatically.
        }
        try {
          activeClient.release();
        } catch {
          // Ignore release errors during shutdown.
        }
      }
    },
  };
}
