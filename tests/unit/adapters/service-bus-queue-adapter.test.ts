import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock @azure/service-bus before importing the adapter
vi.mock('@azure/service-bus', () => ({
  ServiceBusClient: vi.fn(),
}));

import { ServiceBusClient } from '@azure/service-bus';
import {
  ServiceBusQueueAdapter,
  type ServiceBusQueueAdapterConfig,
} from '../../../src/adapters/azure-service-bus/service-bus-queue-adapter.js';
import type { QueueMessage } from '../../../src/types/queue-message.js';

const MockServiceBusClient = ServiceBusClient as unknown as ReturnType<typeof vi.fn>;

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

function createMockReceiver() {
  return {
    receiveMessages: vi.fn().mockResolvedValue([]),
    completeMessage: vi.fn().mockResolvedValue(undefined),
    abandonMessage: vi.fn().mockResolvedValue(undefined),
    renewMessageLock: vi.fn().mockResolvedValue(undefined),
    deadLetterMessage: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockClient(receiver: ReturnType<typeof createMockReceiver>) {
  return {
    createReceiver: vi.fn().mockReturnValue(receiver),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function baseConfig(
  overrides: Partial<ServiceBusQueueAdapterConfig> = {},
): ServiceBusQueueAdapterConfig {
  return {
    connectionString: 'Endpoint=sb://test.servicebus.windows.net/;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=fakeKey',
    queueName: 'test-queue',
    ...overrides,
  };
}

function makeServiceBusMessage(overrides: {
  messageId?: string | number;
  sequenceNumber?: bigint;
  body?: unknown;
  applicationProperties?: Record<string, string | number | boolean>;
  deliveryCount?: number;
} = {}) {
  return {
    messageId: overrides.messageId,
    sequenceNumber: overrides.sequenceNumber,
    body: overrides.body ?? 'hello',
    applicationProperties: overrides.applicationProperties,
    deliveryCount: overrides.deliveryCount ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ServiceBusQueueAdapter', () => {
  let mockReceiver: ReturnType<typeof createMockReceiver>;
  let mockClient: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockReceiver = createMockReceiver();
    mockClient = createMockClient(mockReceiver);
    MockServiceBusClient.mockImplementation(() => mockClient);
  });

  // -----------------------------------------------------------------------
  // constructor
  // -----------------------------------------------------------------------

  describe('constructor', () => {
    it('stores the config', () => {
      const config = baseConfig({ maxWaitTimeInMs: 5000 });
      const adapter = new ServiceBusQueueAdapter(config);
      expect(adapter).toBeDefined();
    });

    it('does not create client or receiver during construction', () => {
      new ServiceBusQueueAdapter(baseConfig());
      expect(MockServiceBusClient).not.toHaveBeenCalled();
    });
  });

  // -----------------------------------------------------------------------
  // start()
  // -----------------------------------------------------------------------

  describe('start()', () => {
    it('creates a new ServiceBusClient when config.client is not provided', async () => {
      const config = baseConfig();
      const adapter = new ServiceBusQueueAdapter(config);
      await adapter.start();

      expect(MockServiceBusClient).toHaveBeenCalledWith(config.connectionString);
      expect(mockClient.createReceiver).toHaveBeenCalledWith('test-queue');
    });

    it('uses config.client when provided and does not create a new ServiceBusClient', async () => {
      const injectedClient = createMockClient(mockReceiver);
      const adapter = new ServiceBusQueueAdapter(
        baseConfig({ client: injectedClient as unknown as ServiceBusClient }),
      );
      await adapter.start();

      expect(MockServiceBusClient).not.toHaveBeenCalled();
      expect(injectedClient.createReceiver).toHaveBeenCalledWith('test-queue');
    });

    it('creates a receiver for the configured queue name', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig({ queueName: 'my-queue' }));
      await adapter.start();

      expect(mockClient.createReceiver).toHaveBeenCalledWith('my-queue');
    });
  });

  // -----------------------------------------------------------------------
  // stop()
  // -----------------------------------------------------------------------

  describe('stop()', () => {
    it('closes receiver and client', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();
      await adapter.stop();

      expect(mockReceiver.close).toHaveBeenCalled();
      expect(mockClient.close).toHaveBeenCalled();
    });

    it('handles receiver.close() throwing without propagating', async () => {
      mockReceiver.close.mockRejectedValue(new Error('receiver already closed'));
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      await expect(adapter.stop()).resolves.toBeUndefined();
      expect(mockClient.close).toHaveBeenCalled();
    });

    it('handles client.close() throwing without propagating', async () => {
      mockClient.close.mockRejectedValue(new Error('client already closed'));
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      await expect(adapter.stop()).resolves.toBeUndefined();
    });

    it('nulls receiver and client after stop', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();
      await adapter.stop();

      await expect(adapter.receive(1)).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('is safe to call stop() when never started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await expect(adapter.stop()).resolves.toBeUndefined();
    });

    it('is safe to call stop() multiple times', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();
      await adapter.stop();
      await expect(adapter.stop()).resolves.toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // receive()
  // -----------------------------------------------------------------------

  describe('receive()', () => {
    it('throws if not started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await expect(adapter.receive(1)).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('calls receiver.receiveMessages with maxMessages and default maxWaitTimeInMs', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      await adapter.receive(5);

      expect(mockReceiver.receiveMessages).toHaveBeenCalledWith(5, {
        maxWaitTimeInMs: 20000,
      });
    });

    it('uses custom maxWaitTimeInMs from config', async () => {
      const adapter = new ServiceBusQueueAdapter(
        baseConfig({ maxWaitTimeInMs: 5000 }),
      );
      await adapter.start();

      await adapter.receive(3);

      expect(mockReceiver.receiveMessages).toHaveBeenCalledWith(3, {
        maxWaitTimeInMs: 5000,
      });
    });

    it('returns an empty array when no messages are available', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const messages = await adapter.receive(10);
      expect(messages).toEqual([]);
    });

    it('uses messageId for id when available', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ messageId: 'msg-abc' }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.id).toBe('msg-abc');
    });

    it('falls back to sequenceNumber for id when messageId is undefined', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ sequenceNumber: BigInt(42) }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.id).toBe('42');
    });

    it('uses empty string for id when both messageId and sequenceNumber are undefined', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({}),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.id).toBe('');
    });

    it('passes string body through directly', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ body: 'plain text body' }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.body).toBe('plain text body');
    });

    it('JSON.stringifies non-string body', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ body: { key: 'value', num: 42 } }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.body).toBe(JSON.stringify({ key: 'value', num: 42 }));
    });

    it('maps applicationProperties to string attributes', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({
          applicationProperties: {
            'x-custom': 'value',
            'x-number': 123,
            'x-bool': true,
          },
        }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.attributes).toEqual({
        'x-custom': 'value',
        'x-number': '123',
        'x-bool': 'true',
      });
    });

    it('returns empty attributes when applicationProperties is undefined', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({}),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.attributes).toEqual({});
    });

    it('computes receiveCount as deliveryCount + 1', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ deliveryCount: 3 }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(4);
    });

    it('sets receiveCount to 1 when deliveryCount is 0', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ deliveryCount: 0 }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(1);
    });

    it('defaults receiveCount to 1 when deliveryCount is undefined', async () => {
      const rawMsg = { body: 'test', messageId: 'x' };
      mockReceiver.receiveMessages.mockResolvedValue([rawMsg]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(1);
    });

    it('stores the raw Service Bus message as handle', async () => {
      const rawMsg = makeServiceBusMessage({ messageId: 'raw-handle-test' });
      mockReceiver.receiveMessages.mockResolvedValue([rawMsg]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.handle).toBe(rawMsg);
    });

    it('maps multiple messages correctly', async () => {
      mockReceiver.receiveMessages.mockResolvedValue([
        makeServiceBusMessage({ messageId: 'msg-1', body: 'first', deliveryCount: 0 }),
        makeServiceBusMessage({ messageId: 'msg-2', body: 'second', deliveryCount: 2 }),
      ]);
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const messages = await adapter.receive(10);
      expect(messages).toHaveLength(2);
      expect(messages[0].id).toBe('msg-1');
      expect(messages[0].body).toBe('first');
      expect(messages[0].receiveCount).toBe(1);
      expect(messages[1].id).toBe('msg-2');
      expect(messages[1].body).toBe('second');
      expect(messages[1].receiveCount).toBe(3);
    });
  });

  // -----------------------------------------------------------------------
  // acknowledge()
  // -----------------------------------------------------------------------

  describe('acknowledge()', () => {
    it('throws if not started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.acknowledge(msg)).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('calls receiver.completeMessage with the message handle', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage({ messageId: 'ack-test' });
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.acknowledge(msg);
      expect(mockReceiver.completeMessage).toHaveBeenCalledWith(handle);
    });
  });

  // -----------------------------------------------------------------------
  // reject()
  // -----------------------------------------------------------------------

  describe('reject()', () => {
    it('throws if not started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.reject(msg)).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('calls receiver.abandonMessage with the message handle', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage({ messageId: 'reject-test' });
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.reject(msg);
      expect(mockReceiver.abandonMessage).toHaveBeenCalledWith(handle);
    });
  });

  // -----------------------------------------------------------------------
  // extendVisibility()
  // -----------------------------------------------------------------------

  describe('extendVisibility()', () => {
    it('throws if not started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.extendVisibility(msg, 30)).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('calls receiver.renewMessageLock with the message handle', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage({ messageId: 'extend-test' });
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.extendVisibility(msg, 60);
      expect(mockReceiver.renewMessageLock).toHaveBeenCalledWith(handle);
    });

    it('ignores the seconds parameter', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage();
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.extendVisibility(msg, 999);
      // renewMessageLock should only receive the handle, no seconds argument
      expect(mockReceiver.renewMessageLock).toHaveBeenCalledTimes(1);
      expect(mockReceiver.renewMessageLock).toHaveBeenCalledWith(handle);
    });
  });

  // -----------------------------------------------------------------------
  // deadLetter()
  // -----------------------------------------------------------------------

  describe('deadLetter()', () => {
    it('throws if not started', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.deadLetter(msg, 'reason')).rejects.toThrow(
        'ServiceBusQueueAdapter not started. Call start() first.',
      );
    });

    it('calls receiver.deadLetterMessage with the handle and reason options', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage({ messageId: 'dl-test' });
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'max retries exceeded');

      expect(mockReceiver.deadLetterMessage).toHaveBeenCalledWith(handle, {
        deadLetterReason: 'max retries exceeded',
        deadLetterErrorDescription: 'Dead lettered by agent-queue-consumer',
      });
    });

    it('passes different reason strings through correctly', async () => {
      const adapter = new ServiceBusQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeServiceBusMessage();
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'processing timeout');

      expect(mockReceiver.deadLetterMessage).toHaveBeenCalledWith(handle, {
        deadLetterReason: 'processing timeout',
        deadLetterErrorDescription: 'Dead lettered by agent-queue-consumer',
      });
    });
  });
});
