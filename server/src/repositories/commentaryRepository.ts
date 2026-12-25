import type { CommentaryItem } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface CommentaryRepository {
  getCached(factsHash: string): Promise<string | null>;
  saveCached(factsHash: string, text: string): Promise<void>;
  saveBallCommentary(item: CommentaryItem): Promise<void>;
  getRecentForMatch(matchId: string, limit?: number): Promise<CommentaryItem[]>;
}

interface BallCommentaryRow {
  match_id: string;
  seq: string | number;
  text: string;
  is_ai: boolean;
}

export function createCommentaryRepository(db: Queryable): CommentaryRepository {
  return {
    async getCached(factsHash: string): Promise<string | null> {
      const result = await db.query<{ text: string }>(
        'SELECT text FROM commentary WHERE facts_hash = $1',
        [factsHash],
      );
      return result.rows[0]?.text ?? null;
    },

    async saveCached(factsHash: string, text: string): Promise<void> {
      await db.query(
        `INSERT INTO commentary (facts_hash, text)
         VALUES ($1, $2)
         ON CONFLICT (facts_hash) DO NOTHING`,
        [factsHash, text],
      );
    },

    async saveBallCommentary(item: CommentaryItem): Promise<void> {
      await db.query(
        `INSERT INTO ball_commentary (match_id, seq, text, is_ai)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (match_id, seq) DO UPDATE
           SET text = EXCLUDED.text,
               is_ai = EXCLUDED.is_ai`,
        [item.matchId, item.seq, item.text, item.isAi],
      );
    },

    async getRecentForMatch(matchId: string, limit = 50): Promise<CommentaryItem[]> {
      const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
      const result = await db.query<BallCommentaryRow>(
        `SELECT match_id, seq, text, is_ai
         FROM ball_commentary
         WHERE match_id = $1
         ORDER BY seq DESC
         LIMIT $2`,
        [matchId, safeLimit],
      );
      return result.rows.reverse().map((row) => ({
        matchId: row.match_id,
        seq: Number(row.seq),
        text: row.text,
        isAi: Boolean(row.is_ai),
      }));
    },
  };
}
