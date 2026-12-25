import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  createLeaderElection,
  type LeaderClientLike,
  type LeaderPoolLike,
} from '../src/services/leaderElection.js';

function createFakeLockPool() {
  let heldBy: object | null = null;
  const emitters = new Map<object, EventEmitter>();

  const pool: LeaderPoolLike = {
    async connect(): Promise<LeaderClientLike> {
      const token = {};
      const emitter = new EventEmitter();
      emitters.set(token, emitter);

      return {
        async query(text: string) {
          if (text.includes('pg_try_advisory_lock')) {
            if (heldBy === null) {
              heldBy = token;
              return { rows: [{ locked: true }] };
            }
            return { rows: [{ locked: false }] };
          }
          if (text.includes('pg_advisory_unlock')) {
            if (heldBy === token) {
              heldBy = null;
            }
            return { rows: [{ pg_advisory_unlock: true }] };
          }
          return { rows: [] };
        },
        on(event, listener) {
          emitter.on(event, listener);
        },
        release() {
          if (heldBy === token) {
            heldBy = null;
          }
        },
      };
    },
  };

  return {
    pool,
    dropCurrentLeader() {
      if (heldBy) {
        const em = emitters.get(heldBy);
        heldBy = null;
        em?.emit('error');
      }
    },
  };
}

describe('leaderElection (Postgres advisory lock)', () => {
  it('ensures only one instance simulates and promotes follower after leader stops', async () => {
    const { pool } = createFakeLockPool();
    const aBecome = vi.fn();
    const aLose = vi.fn();
    const bBecome = vi.fn();
    const bLose = vi.fn();

    const instanceA = createLeaderElection({
      pool,
      retryMs: 30,
      instanceId: 'A',
      onBecomeLeader: aBecome,
      onLoseLeader: aLose,
    });
    const instanceB = createLeaderElection({
      pool,
      retryMs: 30,
      instanceId: 'B',
      onBecomeLeader: bBecome,
      onLoseLeader: bLose,
    });

    expect(await instanceA.start()).toBe(true);
    expect(await instanceB.start()).toBe(false);
    expect(instanceA.isLeader()).toBe(true);
    expect(instanceB.isLeader()).toBe(false);
    expect(aBecome).toHaveBeenCalledTimes(1);
    expect(bBecome).not.toHaveBeenCalled();

    // Stop instance A -> instance B acquires lock on retry.
    await instanceA.stop();
    expect(aLose).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(instanceB.isLeader()).toBe(true);
    expect(bBecome).toHaveBeenCalledTimes(1);

    await instanceB.stop();
    expect(bLose).toHaveBeenCalledTimes(1);
  });

  it('drops leadership immediately if the dedicated lock connection drops', async () => {
    const { pool, dropCurrentLeader } = createFakeLockPool();
    const onLoseLeader = vi.fn();

    const instance = createLeaderElection({
      pool,
      retryMs: 1_000,
      instanceId: 'A',
      onBecomeLeader: vi.fn(),
      onLoseLeader,
    });

    expect(await instance.start()).toBe(true);
    dropCurrentLeader();
    expect(instance.isLeader()).toBe(false);
    expect(onLoseLeader).toHaveBeenCalledTimes(1);

    await instance.stop();
  });
});
