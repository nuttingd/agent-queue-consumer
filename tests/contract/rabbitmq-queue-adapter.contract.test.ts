import type * as amqp from 'amqplib';
import type { GetMessage, GetMessageFields, MessageProperties } from 'amqplib/properties';
import { describeQueueAdapter } from '../../src/testing/contract/queue-adapter.contract-tests.js';
import { RabbitMqQueueAdapter } from '../../src/adapters/rabbitmq/rabbitmq-queue-adapter.js';

// ---------------------------------------------------------------------------
// Mock in-memory RabbitMQ connection + channel
// ---------------------------------------------------------------------------

interface StoredMessage {
  content: Buffer;
  fields: GetMessageFields;
  properties: MessageProperties;
}

function createMockConnection() {
  const messages: StoredMessage[] = [];
  const inFlight = new Map<number, StoredMessage>();
  let nextTag = 1;

  function buildMessage(body: string): StoredMessage {
    const tag = nextTag++;
    return {
      content: Buffer.from(body),
      fields: {
        deliveryTag: tag,
        redelivered: false,
        exchange: '',
        routingKey: '',
        messageCount: 0,
      },
      properties: {
        messageId: `msg-${tag}`,
        headers: {},
        contentType: undefined,
        contentEncoding: undefined,
        deliveryMode: undefined,
        priority: undefined,
        correlationId: undefined,
        replyTo: undefined,
        expiration: undefined,
        timestamp: undefined,
        type: undefined,
        userId: undefined,
        appId: undefined,
        clusterId: undefined,
      },
    };
  }

  const channel = {
    get: async (
      _queue: string,
      _options?: amqp.Options.Get,
    ): Promise<GetMessage | false> => {
      const msg = messages.shift();
      if (!msg) {
        return false;
      }
      inFlight.set(msg.fields.deliveryTag, msg);
      return msg as GetMessage;
    },

    ack: (_msg: GetMessage): void => {
      const stored = _msg as unknown as StoredMessage;
      inFlight.delete(stored.fields.deliveryTag);
    },

    nack: (
      _msg: GetMessage,
      _allUpTo?: boolean,
      _requeue?: boolean,
    ): void => {
      const stored = _msg as unknown as StoredMessage;
      inFlight.delete(stored.fields.deliveryTag);
      if (_requeue) {
        stored.fields.redelivered = true;
        messages.push(stored);
      }
    },

    publish: (
      _exchange: string,
      _routingKey: string,
      _content: Buffer,
      _options?: amqp.Options.Publish,
    ): boolean => {
      // no-op for dead-letter publishing
      return true;
    },

    prefetch: async (_count: number): Promise<void> => {
      // no-op
    },

    close: async (): Promise<void> => {
      // no-op
    },

    on: (_event: string, _listener: (...args: unknown[]) => void): void => {
      // no-op
    },
  };

  const connection = {
    createChannel: async () => channel,

    close: async (): Promise<void> => {
      // no-op
    },

    on: (_event: string, _listener: (...args: unknown[]) => void): void => {
      // no-op
    },
  };

  return {
    connection: connection as unknown as amqp.ChannelModel,
    enqueue: (body: string) => {
      messages.push(buildMessage(body));
    },
  };
}

// ---------------------------------------------------------------------------
// Contract tests
// ---------------------------------------------------------------------------

let mock: ReturnType<typeof createMockConnection>;

describeQueueAdapter({
  createInstance: () => {
    mock = createMockConnection();
    return new RabbitMqQueueAdapter({
      url: 'amqp://localhost',
      queueName: 'test-queue',
      connection: mock.connection,
    });
  },
  enqueueMessage: async (body: string) => {
    mock.enqueue(body);
  },
});
