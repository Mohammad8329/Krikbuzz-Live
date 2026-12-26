import type {
  LeaderboardEntry,
  PredictionBucket,
  PredictionRecord,
} from '@krikbuzz/shared';
import { scorePrediction } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface CreatePredictionInput {
  userId: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}

export interface PredictionRepository {
  create(input: CreatePredictionInput): Promise<PredictionRecord>;
  scoreOver(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
  ): Promise<number>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;
}

interface PredictionRow {
  user_id: string;
  match_id: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
}

interface LeaderboardRow {
  user_id: string;
  name: string;
  points: string | number;
  predictions: string | number;
}

export class DuplicatePredictionError extends Error {
  constructor() {
    super('You already submitted a prediction for this over');
    this.name = 'DuplicatePredictionError';
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

function mapPrediction(row: PredictionRow): PredictionRecord {
  return {
    userId: row.user_id,
    matchId: row.match_id,
    cycle: Number(row.cycle),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over),
    bucket: row.bucket,
    points: row.points === null ? null : Number(row.points),
  };
}

export function createPredictionRepository(db: Queryable): PredictionRepository {
  return {
    async create(input: CreatePredictionInput): Promise<PredictionRecord> {
      try {
        const result = await db.query<PredictionRow>(
          `INSERT INTO predictions (user_id, match_id, cycle, innings, over, bucket)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING user_id, match_id, cycle, innings, over, bucket, points`,
          [input.userId, input.matchId, input.cycle, input.innings, input.over, input.bucket],
        );
        const row = result.rows[0];
        if (!row) {
          throw new Error('Failed to create prediction');
        }
        return mapPrediction(row);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new DuplicatePredictionError();
        }
        throw err;
      }
    },

    async scoreOver(
      matchId: string,
      cycle: number,
      innings: 1 | 2,
      over: number,
      actualRuns: number,
    ): Promise<number> {
      const pending = await db.query<{ user_id: string; bucket: PredictionBucket }>(
        `SELECT user_id, bucket
         FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 AND points IS NULL`,
        [matchId, cycle, innings, over],
      );

      let scoredCount = 0;
      for (const row of pending.rows) {
        const { points } = scorePrediction(row.bucket, actualRuns);
        await db.query(
          `UPDATE predictions
           SET points = $5
           WHERE user_id = $1 AND match_id = $2 AND cycle = $3 AND innings = $4 AND over = $6`,
          [row.user_id, matchId, cycle, innings, points, over],
        );
        scoredCount += 1;
      }

      return scoredCount;
    },

    async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
      const result = await db.query<LeaderboardRow>(
        `SELECT u.id AS user_id,
                u.name AS name,
                COALESCE(SUM(p.points), 0) AS points,
                COUNT(p.user_id) AS predictions
         FROM predictions p
         INNER JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1
           AND u.role <> 'admin'
         GROUP BY u.id, u.name
         ORDER BY points DESC, predictions DESC, u.name ASC
         LIMIT 50`,
        [matchId],
      );

      return result.rows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.user_id,
        name: row.name,
        points: Number(row.points),
        predictions: Number(row.predictions),
      }));
    },
  };
}
