import type { ChatMessage } from '@krikbuzz/shared';

export const USER_COLORS: readonly string[] = [
  '#ff7b72',
  '#79c0ff',
  '#7ee787',
  '#d2a8ff',
  '#ffa657',
  '#a5d6ff',
  '#ff9bce',
  '#56d4dd',
] as const;

export const MAX_RENDERED_CHAT_MESSAGES = 200;

export function getUserColor(username: string): string {
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = (hash * 31 + username.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % USER_COLORS.length;
  return USER_COLORS[index]!;
}

export interface PendingChatMessage {
  clientId: string;
  confirmedId?: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export type DisplayChatMessage =
  | (ChatMessage & { pending: false })
  | (Omit<PendingChatMessage, 'clientId' | 'confirmedId'> & { id: string; pending: true });

/**
 * Merges confirmed WS messages with optimistic pending entries, deduplicating any
 * pending item whose confirmedId (or matching user+text while awaiting WS) arrived,
 * and caps the resulting ring buffer to the latest `limit` items.
 */
export function mergeChatMessages(
  confirmed: readonly ChatMessage[],
  pending: readonly PendingChatMessage[],
  limit: number = MAX_RENDERED_CHAT_MESSAGES,
): DisplayChatMessage[] {
  const confirmedIds = new Set(confirmed.map((m) => m.id));

  const merged: DisplayChatMessage[] = confirmed.map((m) => ({
    ...m,
    pending: false as const,
  }));

  for (const item of pending) {
    if (item.confirmedId && confirmedIds.has(item.confirmedId)) {
      continue;
    }
    merged.push({
      id: item.confirmedId ?? item.clientId,
      userId: item.userId,
      userName: item.userName,
      text: item.text,
      createdAt: item.createdAt,
      pending: true as const,
    });
  }

  return merged.slice(-limit);
}
