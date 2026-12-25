import type { BallRecord } from '@krikbuzz/shared';
import {
  DEFAULT_SIMULATOR_INTERVAL_MS,
  DEFAULT_SIMULATOR_SEED,
  MAX_CYCLES_TO_KEEP,
} from '../domain/demoMatch.js';
import {
  advanceSimulation,
  createInitialSimulationState,
  type SimulationState,
} from '../domain/simulator.js';
import type { MatchRepository } from '../repositories/matchRepository.js';

export interface SimulatorBallMeta {
  inningsEnded: boolean;
  startedNewCycle: boolean;
}

export interface SimulatorManagerOptions {
  matchRepository: MatchRepository;
  intervalMs?: number;
  seed?: number;
  /** Gate automatic timers (e.g., only the advisory-lock leader should run setInterval). */
  canAutoSimulate?: () => boolean;
  onBall?: (ball: BallRecord, meta: SimulatorBallMeta) => void | Promise<void>;
}

export interface SimulatorManager {
  isRunning(matchId: string): boolean;
  start(matchId: string): Promise<boolean>;
  resumeIfLive(matchId: string): Promise<boolean>;
  stop(matchId: string): Promise<boolean>;
  step(matchId: string): Promise<BallRecord | null>;
  stopAll(): void;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export function createSimulatorManager(options: SimulatorManagerOptions): SimulatorManager {
  const intervalMs = options.intervalMs ?? DEFAULT_SIMULATOR_INTERVAL_MS;
  const seed = options.seed ?? DEFAULT_SIMULATOR_SEED;
  const canAutoSimulate = options.canAutoSimulate ?? (() => true);
  const repo = options.matchRepository;

  const states = new Map<string, SimulationState>();
  const timers = new Map<string, ReturnType<typeof setInterval>>();
  const chains = new Map<string, Promise<unknown>>();

  function serialize<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = chains.get(matchId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    chains.set(matchId, next);
    return next;
  }

  function clearLocalTimer(matchId: string): void {
    const timer = timers.get(matchId);
    if (timer) {
      clearInterval(timer);
      timers.delete(matchId);
    }
  }

  function ensureLocalTimer(matchId: string): void {
    if (timers.has(matchId) || !canAutoSimulate()) {
      return;
    }
    const timer = setInterval(() => {
      void serialize(matchId, () => stepInternal(matchId, true, true)).catch((err: unknown) => {
        console.error(`Simulator tick failed for ${matchId}:`, err);
      });
    }, intervalMs);
    timers.set(matchId, timer);
  }

  async function ensureState(matchId: string): Promise<SimulationState | null> {
    const existing = states.get(matchId);
    if (existing) {
      return existing;
    }

    const match = await repo.findMatchById(matchId);
    if (!match) {
      return null;
    }

    const lastSeq = await repo.getLastSeq(matchId);
    const cycleBalls = await repo.getBallsForCycle(matchId, match.cycle);
    const state = createInitialSimulationState(
      { matchId: match.id, teams: match.teams, players: match.players },
      match.cycle,
      lastSeq,
      cycleBalls,
      seed,
    );
    states.set(matchId, state);
    return state;
  }

  async function stepInternal(
    matchId: string,
    retryOnConflict = true,
    fromTimer = false,
  ): Promise<BallRecord | null> {
    if (fromTimer) {
      if (!canAutoSimulate()) {
        clearLocalTimer(matchId);
        return null;
      }
      // Respect persistent admin pause across instances and concurrent stop requests.
      const latest = await repo.findMatchById(matchId);
      if (!latest || latest.status !== 'live') {
        clearLocalTimer(matchId);
        return null;
      }
    }

    const state = await ensureState(matchId);
    if (!state) {
      return null;
    }

    const result = advanceSimulation(state);
    let saved: BallRecord;
    try {
      saved = await repo.insertBall(result.ball);
    } catch (err) {
      if (retryOnConflict && isUniqueViolation(err)) {
        // Another instance (e.g., during a rolling deploy) already inserted this seq.
        // Drop the stale in-memory state, reload from Postgres, and retry once.
        states.delete(matchId);
        return stepInternal(matchId, false, fromTimer);
      }
      throw err;
    }
    states.set(matchId, result.nextState);

    if (result.startedNewCycle) {
      const status = timers.has(matchId) ? 'live' : 'paused';
      await repo.updateMatchState(matchId, result.nextState.cycle, status);
      await repo.pruneOldCycles(matchId, result.nextState.cycle, MAX_CYCLES_TO_KEEP);
    }

    if (options.onBall) {
      await options.onBall(saved, {
        inningsEnded: result.inningsEnded,
        startedNewCycle: result.startedNewCycle,
      });
    }

    return saved;
  }

  return {
    isRunning(matchId: string): boolean {
      return timers.has(matchId);
    },

    async start(matchId: string): Promise<boolean> {
      const match = await repo.findMatchById(matchId);
      if (!match) {
        return false;
      }

      const state = await serialize(matchId, () => ensureState(matchId));
      const cycle = state?.cycle ?? match.cycle;
      await repo.updateMatchState(matchId, cycle, 'live');
      ensureLocalTimer(matchId);
      return true;
    },

    async resumeIfLive(matchId: string): Promise<boolean> {
      const match = await repo.findMatchById(matchId);
      if (!match || match.status !== 'live') {
        clearLocalTimer(matchId);
        return false;
      }

      await serialize(matchId, () => ensureState(matchId));
      ensureLocalTimer(matchId);
      return timers.has(matchId);
    },

    async stop(matchId: string): Promise<boolean> {
      const match = await repo.findMatchById(matchId);
      if (!match) {
        return false;
      }

      clearLocalTimer(matchId);
      const currentCycle = states.get(matchId)?.cycle ?? match.cycle;
      await repo.updateMatchState(matchId, currentCycle, 'paused');
      return true;
    },

    async step(matchId: string): Promise<BallRecord | null> {
      return serialize(matchId, () => stepInternal(matchId, true, false));
    },

    stopAll(): void {
      for (const timer of timers.values()) {
        clearInterval(timer);
      }
      timers.clear();
    },
  };
}
