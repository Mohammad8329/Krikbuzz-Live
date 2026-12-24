import type {
  BallRecord,
  ExtraType,
  MatchPlayers,
  MatchStatus,
  MatchTeams,
} from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';
import {
  DEMO_MATCH_ID,
  DEMO_MATCH_PLAYERS,
  DEMO_MATCH_TEAMS,
  MAX_CYCLES_TO_KEEP,
} from '../domain/demoMatch.js';

export interface StoredMatch {
  id: string;
  teams: MatchTeams;
  players: MatchPlayers;
  status: MatchStatus;
  cycle: number;
}

export interface MatchRepository {
  ensureDemoMatch(): Promise<StoredMatch>;
  listMatches(): Promise<StoredMatch[]>;
  findMatchById(id: string): Promise<StoredMatch | null>;
  getLastSeq(matchId: string): Promise<number>;
  getBallsSince(matchId: string, since: number): Promise<BallRecord[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]>;
  insertBall(ball: BallRecord): Promise<BallRecord>;
  updateMatchState(matchId: string, cycle: number, status: MatchStatus): Promise<void>;
  pruneOldCycles(matchId: string, currentCycle: number, keepCycles?: number): Promise<number>;
}

interface MatchRow {
  id: string;
  teams: MatchTeams;
  players: MatchPlayers;
  status: MatchStatus;
  cycle: number;
}

interface BallRow {
  match_id: string;
  seq: string | number;
  cycle: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: ExtraType | null;
  wicket: boolean;
  legal: boolean;
}

function mapMatch(row: MatchRow): StoredMatch {
  return {
    id: row.id,
    teams: row.teams,
    players: row.players,
    status: row.status,
    cycle: Number(row.cycle),
  };
}

function mapBall(row: BallRow): BallRecord {
  return {
    matchId: row.match_id,
    // Postgres BIGINT comes back as a string from pg; PRD requires integer seq.
    seq: Number(row.seq),
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over),
    ball: Number(row.ball),
    batter: row.batter,
    bowler: row.bowler,
    runsBat: Number(row.runs_bat),
    extras: Number(row.extras),
    extraType: row.extra_type,
    wicket: Boolean(row.wicket),
    legal: Boolean(row.legal),
  };
}

export function createMatchRepository(db: Queryable): MatchRepository {
  return {
    async ensureDemoMatch(): Promise<StoredMatch> {
      await db.query(
        `INSERT INTO matches (id, teams, players, status, cycle)
         VALUES ($1, $2::jsonb, $3::jsonb, 'live', 1)
         ON CONFLICT (id) DO NOTHING`,
        [DEMO_MATCH_ID, JSON.stringify(DEMO_MATCH_TEAMS), JSON.stringify(DEMO_MATCH_PLAYERS)],
      );

      const match = await this.findMatchById(DEMO_MATCH_ID);
      if (!match) {
        throw new Error('Failed to seed demo match');
      }
      return match;
    },

    async listMatches(): Promise<StoredMatch[]> {
      const result = await db.query<MatchRow>(
        'SELECT id, teams, players, status, cycle FROM matches ORDER BY id ASC',
      );
      return result.rows.map(mapMatch);
    },

    async findMatchById(id: string): Promise<StoredMatch | null> {
      const result = await db.query<MatchRow>(
        'SELECT id, teams, players, status, cycle FROM matches WHERE id = $1',
        [id],
      );
      const row = result.rows[0];
      return row ? mapMatch(row) : null;
    },

    async getLastSeq(matchId: string): Promise<number> {
      const result = await db.query<{ last_seq: string | number }>(
        'SELECT COALESCE(MAX(seq), 0) AS last_seq FROM balls WHERE match_id = $1',
        [matchId],
      );
      return Number(result.rows[0]?.last_seq ?? 0);
    },

    async getBallsSince(matchId: string, since: number): Promise<BallRecord[]> {
      const result = await db.query<BallRow>(
        `SELECT match_id, seq, cycle, innings, over, ball, batter, bowler,
                runs_bat, extras, extra_type, wicket, legal
         FROM balls
         WHERE match_id = $1 AND seq > $2
         ORDER BY seq ASC`,
        [matchId, since],
      );
      return result.rows.map(mapBall);
    },

    async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
      const result = await db.query<BallRow>(
        `SELECT match_id, seq, cycle, innings, over, ball, batter, bowler,
                runs_bat, extras, extra_type, wicket, legal
         FROM balls
         WHERE match_id = $1 AND cycle = $2
         ORDER BY seq ASC`,
        [matchId, cycle],
      );
      return result.rows.map(mapBall);
    },

    async insertBall(ball: BallRecord): Promise<BallRecord> {
      const result = await db.query<BallRow>(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over, ball, batter, bowler,
           runs_bat, extras, extra_type, wicket, legal
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING match_id, seq, cycle, innings, over, ball, batter, bowler,
                   runs_bat, extras, extra_type, wicket, legal`,
        [
          ball.matchId,
          ball.seq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ball,
          ball.batter,
          ball.bowler,
          ball.runsBat,
          ball.extras,
          ball.extraType,
          ball.wicket,
          ball.legal,
        ],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to insert ball');
      }
      return mapBall(row);
    },

    async updateMatchState(matchId: string, cycle: number, status: MatchStatus): Promise<void> {
      await db.query('UPDATE matches SET cycle = $2, status = $3 WHERE id = $1', [
        matchId,
        cycle,
        status,
      ]);
    },

    async pruneOldCycles(
      matchId: string,
      currentCycle: number,
      keepCycles: number = MAX_CYCLES_TO_KEEP,
    ): Promise<number> {
      const minCycleToKeep = currentCycle - keepCycles + 1;
      if (minCycleToKeep <= 1) {
        return 0;
      }
      const result = await db.query(
        'DELETE FROM balls WHERE match_id = $1 AND cycle < $2',
        [matchId, minCycleToKeep],
      );
      return result.rowCount ?? 0;
    },
  };
}
