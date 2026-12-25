import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@krikbuzz/shared';
import {
  getUserColor,
  mergeChatMessages,
  USER_COLORS,
} from '../../web/src/lib/chatUtils.js';

function makeMsg(id: string, text: string, userName = 'Asha'): ChatMessage {
  return {
    id,
    matchId: 'demo',
    userId: 'u1',
    userName,
    text,
    createdAt: '2026-12-26T00:00:00.000Z',
  };
}

describe('chatUtils', () => {
  it('assigns deterministic high-contrast colors from the palette', () => {
    const color1 = getUserColor('Asha');
    const color2 = getUserColor('Asha');
    expect(color1).toBe(color2);
    expect(USER_COLORS).toContain(color1);
  });

  it('deduplicates optimistic messages once confirmed id arrives over WebSocket', () => {
    const confirmed = [makeMsg('srv-1', 'Hello!'), makeMsg('srv-2', 'Six!')];
    const pending = [
      {
        clientId: 'p-1',
        confirmedId: 'srv-2',
        userId: 'u1',
        userName: 'Asha',
        text: 'Six!',
        createdAt: '2026-12-26T00:00:01.000Z',
      },
      {
        clientId: 'p-2',
        userId: 'u1',
        userName: 'Asha',
        text: 'Still sending',
        createdAt: '2026-12-26T00:00:02.000Z',
      },
    ];

    const merged = mergeChatMessages(confirmed, pending, 200);
    expect(merged.map((m) => m.id)).toEqual(['srv-1', 'srv-2', 'p-2']);
    expect(merged[1]?.pending).toBe(false);
    expect(merged[2]?.pending).toBe(true);
  });

  it('caps the rendered message list to the latest 200 items', () => {
    const confirmed = Array.from({ length: 240 }, (_, i) => makeMsg(`m-${i}`, `msg ${i}`));
    const merged = mergeChatMessages(confirmed, [], 200);
    expect(merged).toHaveLength(200);
    expect(merged[0]?.id).toBe('m-40');
    expect(merged[199]?.id).toBe('m-239');
  });
});
