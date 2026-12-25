import { Redis } from 'ioredis';
import type { WsServerMessage } from '@krikbuzz/shared';

export type EventHandler = (event: WsServerMessage) => void;

export interface EventBus {
  publish(event: WsServerMessage): Promise<void>;
  subscribe(handler: EventHandler): Promise<void>;
  close(): Promise<void>;
}

export const DEFAULT_EVENT_CHANNEL = 'krikbuzz:match-events';

export function createLocalEventBus(): EventBus {
  const handlers = new Set<EventHandler>();

  return {
    async publish(event: WsServerMessage): Promise<void> {
      for (const handler of handlers) {
        handler(event);
      }
    },

    async subscribe(handler: EventHandler): Promise<void> {
      handlers.add(handler);
    },

    async close(): Promise<void> {
      handlers.clear();
    },
  };
}

export function createRedisEventBus(
  redisUrl: string,
  channel: string = DEFAULT_EVENT_CHANNEL,
): EventBus {
  const pub = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
  });
  const sub = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
  });

  const handlers = new Set<EventHandler>();
  let subscribed = false;

  pub.on('error', (err) => {
    console.error('Redis pub error:', err.message);
  });
  sub.on('error', (err) => {
    console.error('Redis sub error:', err.message);
  });

  sub.on('message', (msgChannel: string, raw: string) => {
    if (msgChannel !== channel) {
      return;
    }
    let event: WsServerMessage;
    try {
      event = JSON.parse(raw) as WsServerMessage;
    } catch {
      return;
    }
    for (const handler of handlers) {
      handler(event);
    }
  });

  return {
    async publish(event: WsServerMessage): Promise<void> {
      if (pub.status === 'wait') {
        await pub.connect();
      }
      await pub.publish(channel, JSON.stringify(event));
    },

    async subscribe(handler: EventHandler): Promise<void> {
      handlers.add(handler);
      if (!subscribed) {
        if (sub.status === 'wait') {
          await sub.connect();
        }
        await sub.subscribe(channel);
        subscribed = true;
      }
    },

    async close(): Promise<void> {
      handlers.clear();
      await Promise.allSettled([
        pub.status === 'end' ? Promise.resolve() : pub.quit(),
        sub.status === 'end' ? Promise.resolve() : sub.quit(),
      ]);
    },
  };
}
