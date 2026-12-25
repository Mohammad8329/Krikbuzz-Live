import { calculateRunRate, formatOvers } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface ScoreStat {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface BatterStat {
  batter: string;
  innings: 1 | 2;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  out: boolean;
}

export interface BowlerStat {
  bowler: string;
  innings: 1 | 2;
  runsConceded: number;
  wickets: number;
  legalBalls: number;
  overs: string;
}

export interface LastWicketStat {
  innings: 1 | 2;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
}

export interface PartnershipStat {
  innings: 1 | 2;
  runs: number;
  balls: number;
  batters: string[];
}

export interface BoundariesStat {
  innings: 1 | 2;
  fours: number;
  sixes: number;
  totalBoundaries: number;
}

export interface BestOverStat {
  over: number;
  runs: number;
}

export interface MatchStatsRepository {
  getCurrentInnings(matchId: string, cycle: number): Promise<1 | 2>;
  getScore(matchId: string, cycle: number, innings: 1 | 2): Promise<ScoreStat>;
  getTopScorer(matchId: string, cycle: number, innings?: 1 | 2): Promise<BatterStat | null>;
  getBatterStats(matchId: string, cycle: number, playerQuery: string): Promise<BatterStat | null>;
  getBowlerFigures(matchId: string, cycle: number, playerQuery: string): Promise<BowlerStat | null>;
  getBestBowler(matchId: string, cycle: number, innings?: 1 | 2): Promise<BowlerStat | null>;
  getLastWicket(matchId: string, cycle: number, innings?: 1 | 2): Promise<LastWicketStat | null>;
  getPartnership(matchId: string, cycle: number, innings: 1 | 2): Promise<PartnershipStat>;
  getBoundaries(matchId: string, cycle: number, innings?: 1 | 2): Promise<BoundariesStat>;
  getBestOver(matchId: string, cycle: number, innings: 1 | 2): Promise<BestOverStat | null>;
}

export function createMatchStatsRepository(db: Queryable): MatchStatsRepository {
  return {
    async getCurrentInnings(matchId, cycle) {
      const result = await db.query<{ innings: number | null }>(
        'SELECT MAX(innings) AS innings FROM balls WHERE match_id = $1 AND cycle = $2',
        [matchId, cycle],
      );
      return Number(result.rows[0]?.innings) === 2 ? 2 : 1;
    },

    async getScore(matchId, cycle, innings) {
      const result = await db.query<{
        runs: string | number;
        wickets: string | number;
        legal_balls: string | number;
      }>(
        `SELECT COALESCE(SUM(runs_bat + extras), 0) AS runs,
                COALESCE(SUM(CASE WHEN wicket THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(CASE WHEN legal THEN 1 ELSE 0 END), 0) AS legal_balls
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
        [matchId, cycle, innings],
      );
      const row = result.rows[0];
      const runs = Number(row?.runs ?? 0);
      const wickets = Number(row?.wickets ?? 0);
      const legalBalls = Number(row?.legal_balls ?? 0);
      return {
        innings,
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        runRate: calculateRunRate(runs, legalBalls),
      };
    },

    async getTopScorer(matchId, cycle, innings) {
      const params: unknown[] = innings ? [matchId, cycle, innings] : [matchId, cycle];
      const inningsClause = innings ? 'AND innings = $3' : '';
      const result = await db.query<{
        batter: string;
        innings: number;
        runs: string | number;
        balls_faced: string | number;
        fours: string | number;
        sixes: string | number;
        is_out: boolean;
      }>(
        `SELECT batter,
                innings,
                COALESCE(SUM(runs_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN extra_type IS DISTINCT FROM 'wide' THEN 1 ELSE 0 END), 0) AS balls_faced,
                COALESCE(SUM(CASE WHEN runs_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN runs_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes,
                BOOL_OR(wicket) AS is_out
         FROM balls
         WHERE match_id = $1 AND cycle = $2 ${inningsClause}
         GROUP BY batter, innings
         ORDER BY runs DESC, balls_faced ASC, batter ASC
         LIMIT 1`,
        params,
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        batter: row.batter,
        innings: Number(row.innings) === 2 ? 2 : 1,
        runs: Number(row.runs),
        ballsFaced: Number(row.balls_faced),
        fours: Number(row.fours),
        sixes: Number(row.sixes),
        out: Boolean(row.is_out),
      };
    },

    async getBatterStats(matchId, cycle, playerQuery) {
      const likePattern = `%${playerQuery.trim()}%`;
      const result = await db.query<{
        batter: string;
        innings: number;
        runs: string | number;
        balls_faced: string | number;
        fours: string | number;
        sixes: string | number;
        is_out: boolean;
      }>(
        `SELECT batter,
                innings,
                COALESCE(SUM(runs_bat), 0) AS runs,
                COALESCE(SUM(CASE WHEN extra_type IS DISTINCT FROM 'wide' THEN 1 ELSE 0 END), 0) AS balls_faced,
                COALESCE(SUM(CASE WHEN runs_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN runs_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes,
                BOOL_OR(wicket) AS is_out
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND LOWER(batter) LIKE LOWER($3)
         GROUP BY batter, innings
         ORDER BY runs DESC, balls_faced DESC
         LIMIT 1`,
        [matchId, cycle, likePattern],
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        batter: row.batter,
        innings: Number(row.innings) === 2 ? 2 : 1,
        runs: Number(row.runs),
        ballsFaced: Number(row.balls_faced),
        fours: Number(row.fours),
        sixes: Number(row.sixes),
        out: Boolean(row.is_out),
      };
    },

    async getBowlerFigures(matchId, cycle, playerQuery) {
      const likePattern = `%${playerQuery.trim()}%`;
      const result = await db.query<{
        bowler: string;
        innings: number;
        runs_conceded: string | number;
        wickets: string | number;
        legal_balls: string | number;
      }>(
        `SELECT bowler,
                innings,
                COALESCE(SUM(
                  CASE
                    WHEN extra_type IN ('bye', 'leg_bye') THEN 0
                    ELSE runs_bat + extras
                  END
                ), 0) AS runs_conceded,
                COALESCE(SUM(CASE WHEN wicket THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(CASE WHEN legal THEN 1 ELSE 0 END), 0) AS legal_balls
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND LOWER(bowler) LIKE LOWER($3)
         GROUP BY bowler, innings
         ORDER BY wickets DESC, runs_conceded ASC
         LIMIT 1`,
        [matchId, cycle, likePattern],
      );
      const row = result.rows[0];
      if (!row) return null;
      const legalBalls = Number(row.legal_balls);
      return {
        bowler: row.bowler,
        innings: Number(row.innings) === 2 ? 2 : 1,
        runsConceded: Number(row.runs_conceded),
        wickets: Number(row.wickets),
        legalBalls,
        overs: formatOvers(legalBalls),
      };
    },

    async getBestBowler(matchId, cycle, innings) {
      const params: unknown[] = innings ? [matchId, cycle, innings] : [matchId, cycle];
      const inningsClause = innings ? 'AND innings = $3' : '';
      const result = await db.query<{
        bowler: string;
        innings: number;
        runs_conceded: string | number;
        wickets: string | number;
        legal_balls: string | number;
      }>(
        `SELECT bowler,
                innings,
                COALESCE(SUM(
                  CASE
                    WHEN extra_type IN ('bye', 'leg_bye') THEN 0
                    ELSE runs_bat + extras
                  END
                ), 0) AS runs_conceded,
                COALESCE(SUM(CASE WHEN wicket THEN 1 ELSE 0 END), 0) AS wickets,
                COALESCE(SUM(CASE WHEN legal THEN 1 ELSE 0 END), 0) AS legal_balls
         FROM balls
         WHERE match_id = $1 AND cycle = $2 ${inningsClause}
         GROUP BY bowler, innings
         ORDER BY wickets DESC, runs_conceded ASC, legal_balls DESC, bowler ASC
         LIMIT 1`,
        params,
      );
      const row = result.rows[0];
      if (!row) return null;
      const legalBalls = Number(row.legal_balls);
      return {
        bowler: row.bowler,
        innings: Number(row.innings) === 2 ? 2 : 1,
        runsConceded: Number(row.runs_conceded),
        wickets: Number(row.wickets),
        legalBalls,
        overs: formatOvers(legalBalls),
      };
    },

    async getLastWicket(matchId, cycle, innings) {
      const params: unknown[] = innings ? [matchId, cycle, innings] : [matchId, cycle];
      const inningsClause = innings ? 'AND innings = $3' : '';
      const result = await db.query<{
        innings: number;
        over: number;
        ball: number;
        batter: string;
        bowler: string;
      }>(
        `SELECT innings, over, ball, batter, bowler
         FROM balls
         WHERE match_id = $1 AND cycle = $2 ${inningsClause} AND wicket = TRUE
         ORDER BY seq DESC
         LIMIT 1`,
        params,
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        innings: Number(row.innings) === 2 ? 2 : 1,
        over: Number(row.over),
        ball: Number(row.ball),
        batter: row.batter,
        bowler: row.bowler,
      };
    },

    async getPartnership(matchId, cycle, innings) {
      const lastWicketResult = await db.query<{ last_wicket_seq: string | number }>(
        `SELECT COALESCE(MAX(seq), 0) AS last_wicket_seq
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND wicket = TRUE`,
        [matchId, cycle, innings],
      );
      const afterSeq = Number(lastWicketResult.rows[0]?.last_wicket_seq ?? 0);

      const partResult = await db.query<{
        runs: string | number;
        balls: string | number;
        batters: string[] | null;
      }>(
        `SELECT COALESCE(SUM(runs_bat + extras), 0) AS runs,
                COALESCE(SUM(CASE WHEN legal THEN 1 ELSE 0 END), 0) AS balls,
                ARRAY_AGG(DISTINCT batter) AS batters
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND seq > $4`,
        [matchId, cycle, innings, afterSeq],
      );
      const row = partResult.rows[0];
      return {
        innings,
        runs: Number(row?.runs ?? 0),
        balls: Number(row?.balls ?? 0),
        batters: row?.batters?.filter(Boolean) ?? [],
      };
    },

    async getBoundaries(matchId, cycle, innings) {
      const params: unknown[] = innings ? [matchId, cycle, innings] : [matchId, cycle];
      const inningsClause = innings ? 'AND innings = $3' : '';
      const result = await db.query<{
        fours: string | number;
        sixes: string | number;
      }>(
        `SELECT COALESCE(SUM(CASE WHEN runs_bat = 4 THEN 1 ELSE 0 END), 0) AS fours,
                COALESCE(SUM(CASE WHEN runs_bat = 6 THEN 1 ELSE 0 END), 0) AS sixes
         FROM balls
         WHERE match_id = $1 AND cycle = $2 ${inningsClause}`,
        params,
      );
      const row = result.rows[0];
      const fours = Number(row?.fours ?? 0);
      const sixes = Number(row?.sixes ?? 0);
      return {
        innings: innings ?? 1,
        fours,
        sixes,
        totalBoundaries: fours + sixes,
      };
    },

    async getBestOver(matchId, cycle, innings) {
      const result = await db.query<{ over: number; runs: string | number }>(
        `SELECT over, COALESCE(SUM(runs_bat + extras), 0) AS runs
         FROM balls
         WHERE match_id = $1 AND cycle = $2 AND innings = $3
         GROUP BY over
         ORDER BY runs DESC, over ASC
         LIMIT 1`,
        [matchId, cycle, innings],
      );
      const row = result.rows[0];
      if (!row) return null;
      return { over: Number(row.over), runs: Number(row.runs) };
    },
  };
}
