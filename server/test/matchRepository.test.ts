import { describe, expect, it, vi } from 'vitest';
import type { QueryResult } from 'pg';
import type { Queryable } from '../src/db/pool.js';
import { createMatchRepository } from '../src/repositories/matchRepository.js';

function makeResult<T>(rows: T[], rowCount = rows.length): QueryResult<T & Record<string, unknown>> {
  return {
    rows: rows as (T & Record<string, unknown>)[],
    command: 'SELECT',
    rowCount,
    oid: 0,
    fields: [],
  };
}

describe('createMatchRepository', () => {
  it('maps BIGINT seq strings to numbers and uses parameterised SQL in getBallsSince', async () => {
    const query = vi.fn<Queryable['query']>().mockResolvedValueOnce(
      makeResult([
        {
          match_id: 'demo',
          seq: '42',
          cycle: 2,
          innings: 1,
          over: 3,
          ball: 4,
          batter: 'R. Sharma',
          bowler: 'M. Siraj',
          runs_bat: 6,
          extras: 0,
          extra_type: null,
          wicket: false,
          legal: true,
        },
      ]),
    );
    const repo = createMatchRepository({ query });

    const balls = await repo.getBallsSince('demo', 41);
    expect(balls).toHaveLength(1);
    expect(balls[0]?.seq).toBe(42);
    expect(typeof balls[0]?.seq).toBe('number');
    expect(query).toHaveBeenCalledWith(expect.stringContaining('seq > $2'), ['demo', 41]);
  });

  it('prunes balls older than the last 3 cycles', async () => {
    const query = vi.fn<Queryable['query']>().mockResolvedValueOnce(makeResult([], 120));
    const repo = createMatchRepository({ query });

    const deleted = await repo.pruneOldCycles('demo', 4, 3);
    expect(deleted).toBe(120);
    // Keeping cycles 2, 3, 4 means deleting cycle < 2
    expect(query).toHaveBeenCalledWith(expect.stringContaining('cycle < $2'), ['demo', 2]);
  });
});
