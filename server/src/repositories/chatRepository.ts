import type { ChatMessage } from '@krikbuzz/shared';
import type { Queryable } from '../db/pool.js';

export interface CreateChatMessageInput {
  matchId: string;
  userId: string;
  userName: string;
  text: string;
}

export interface ChatRepository {
  create(input: CreateChatMessageInput): Promise<ChatMessage>;
  listRecent(matchId: string, limit?: number): Promise<ChatMessage[]>;
}

interface ChatRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: Date | string;
}

function mapChat(row: ChatRow): ChatMessage {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export function createChatRepository(db: Queryable): ChatRepository {
  return {
    async create(input: CreateChatMessageInput): Promise<ChatMessage> {
      const result = await db.query<Pick<ChatRow, 'id' | 'match_id' | 'user_id' | 'text' | 'created_at'>>(
        `INSERT INTO chat_messages (match_id, user_id, text)
         VALUES ($1, $2, $3)
         RETURNING id, match_id, user_id, text, created_at`,
        [input.matchId, input.userId, input.text],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to insert chat message');
      }

      return {
        id: row.id,
        matchId: row.match_id,
        userId: row.user_id,
        userName: input.userName,
        text: row.text,
        createdAt:
          row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      };
    },

    async listRecent(matchId: string, limit = 30): Promise<ChatMessage[]> {
      const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
      const result = await db.query<ChatRow>(
        `SELECT c.id, c.match_id, c.user_id, u.name AS user_name, c.text, c.created_at
         FROM chat_messages c
         INNER JOIN users u ON u.id = c.user_id
         WHERE c.match_id = $1
         ORDER BY c.created_at DESC
         LIMIT $2`,
        [matchId, safeLimit],
      );
      // Return oldest-to-newest for display order.
      return result.rows.reverse().map(mapChat);
    },
  };
}
