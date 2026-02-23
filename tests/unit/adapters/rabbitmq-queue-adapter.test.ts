import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock amqplib before importing the adapter
vi.mock('amqplib', () => ({
  connect: vi.fn(),
}));

import * as amqp from 'amqplib';
import {
  RabbitMqQueueAdapter,
  type RabbitMqQueueAdapterConfig,
} from '../../../src/adapters/rabbitmq/rabbitmq-queue-adapter.js';
import type { QueueMessage } from '../../../src/types/queue-message.js';

const mockConnect = amqp.connect as ReturnType<typeof vi.fn>;

// ---------------------------------------------------------------------------
// Mock factories
// ---------------------------------------------------------------------------

function createMockChannel() {
  return {
    on: vi.fn(),
    prefetch: vi.fn().mockResolvedValue(undefined),
    get: vi.fn().mockResolvedValue(false),
    ack: vi.fn(),
    nack: vi.fn(),
    publish: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockConnection(channel: ReturnType<typeof createMockChannel>) {
  return {
    on: vi.fn(),
    createChannel: vi.fn().mockResolvedValue(channel),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function baseConfig(overrides: Partial<RabbitMqQueueAdapterConfig> = {}): RabbitMqQueueAdapterConfig {
  return {
    url: 'amqp://localhost',
    queueName: 'test-queue',
    ...overrides,
  };
}

function makeGetMessage(overrides: {
  content?: Buffer;
  deliveryTag?: number;
  messageId?: string;
  redelivered?: boolean;
  headers?: Record<string, unknown>;
} = {}) {
  return {
    content: overrides.content ?? Buffer.from('hello'),
    fields: {
      deliveryTag: overrides.deliveryTag ?? 1,
      redelivered: overrides.redelivered ?? false,
      exchange: '',
      routingKey: 'test-queue',
    },
    properties: {
      messageId: overrides.messageId,
      headers: overrides.headers ?? null,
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('RabbitMqQueueAdapter', () => {
  let mockChannel: ReturnType<typeof createMockChannel>;
  let mockConnection: ReturnType<typeof createMockConnection>;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockChannel = createMockChannel();
    mockConnection = createMockConnection(mockChannel);
    mockConnect.mockResolvedValue(mockConnection);
  });

  // -----------------------------------------------------------------------
  // constructor
  // -----------------------------------------------------------------------

  describe('constructor', () => {
    it('stores the config', () => {
      const config = baseConfig({ prefetch: 5, deadLetterExchange: 'dlx' });
      const adapter = new RabbitMqQueueAdapter(config);
      // The adapter should be constructable without side effects; proving it
      // does not throw is sufficient. Further behaviour is tested via start().
      expect(adapter).toBeDefined();
    });
  });

  // -----------------------------------------------------------------------
  // start()
  // -----------------------------------------------------------------------

  describe('start()', () => {
    it('connects via amqp.connect when no config.connection is provided', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      expect(mockConnect).toHaveBeenCalledWith('amqp://localhost', { heartbeat: 60 });
      expect(mockConnection.createChannel).toHaveBeenCalled();
      expect(mockChannel.prefetch).toHaveBeenCalledWith(1);
    });

    it('uses config.connection when provided and does not call amqp.connect', async () => {
      const injectedConnection = createMockConnection(mockChannel);
      const adapter = new RabbitMqQueueAdapter(
        baseConfig({ connection: injectedConnection as unknown as amqp.ChannelModel }),
      );
      await adapter.start();

      expect(mockConnect).not.toHaveBeenCalled();
      expect(injectedConnection.createChannel).toHaveBeenCalled();
    });

    it('respects custom prefetch value', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig({ prefetch: 10 }));
      await adapter.start();

      expect(mockChannel.prefetch).toHaveBeenCalledWith(10);
    });

    it('respects custom heartbeat value', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig({ heartbeat: 30 }));
      await adapter.start();

      expect(mockConnect).toHaveBeenCalledWith('amqp://localhost', { heartbeat: 30 });
    });

    it('registers error and close handlers on connection and channel', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const connectionEvents = mockConnection.on.mock.calls.map(
        (call: [string, (...args: unknown[]) => void]) => call[0],
      );
      const channelEvents = mockChannel.on.mock.calls.map(
        (call: [string, (...args: unknown[]) => void]) => call[0],
      );

      expect(connectionEvents).toContain('error');
      expect(connectionEvents).toContain('close');
      expect(channelEvents).toContain('error');
      expect(channelEvents).toContain('close');
    });
  });

  // -----------------------------------------------------------------------
  // stop()
  // -----------------------------------------------------------------------

  describe('stop()', () => {
    it('closes channel and connection', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();
      await adapter.stop();

      expect(mockChannel.close).toHaveBeenCalled();
      expect(mockConnection.close).toHaveBeenCalled();
    });

    it('handles channel.close() throwing without propagating', async () => {
      mockChannel.close.mockRejectedValue(new Error('channel already closed'));
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      await expect(adapter.stop()).resolves.toBeUndefined();
      expect(mockConnection.close).toHaveBeenCalled();
    });

    it('handles connection.close() throwing without propagating', async () => {
      mockConnection.close.mockRejectedValue(new Error('connection already closed'));
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      await expect(adapter.stop()).resolves.toBeUndefined();
    });

    it('nulls channel and connection after stop', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();
      await adapter.stop();

      // After stopping, any method requiring the channel should throw
      await expect(adapter.receive(1)).rejects.toThrow(
        'RabbitMQ channel is not initialised. Call start() first.',
      );
    });

    it('is safe to call stop() when never started', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await expect(adapter.stop()).resolves.toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // receive()
  // -----------------------------------------------------------------------

  describe('receive()', () => {
    it('throws if channel is not initialised', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await expect(adapter.receive(1)).rejects.toThrow(
        'RabbitMQ channel is not initialised. Call start() first.',
      );
    });

    it('returns an empty array when no messages are available', async () => {
      mockChannel.get.mockResolvedValue(false);
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const messages = await adapter.receive(5);
      expect(messages).toEqual([]);
    });

    it('calls channel.get up to maxMessages times', async () => {
      mockChannel.get
        .mockResolvedValueOnce(makeGetMessage())
        .mockResolvedValueOnce(makeGetMessage({ deliveryTag: 2 }))
        .mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const messages = await adapter.receive(5);
      expect(messages).toHaveLength(2);
      expect(mockChannel.get).toHaveBeenCalledTimes(3);
    });

    it('stops fetching after maxMessages even if more are available', async () => {
      mockChannel.get.mockResolvedValue(makeGetMessage());

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const messages = await adapter.receive(2);
      expect(messages).toHaveLength(2);
      expect(mockChannel.get).toHaveBeenCalledTimes(2);
    });

    it('uses messageId for id when available', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ messageId: 'msg-abc', deliveryTag: 7 }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.id).toBe('msg-abc');
    });

    it('falls back to deliveryTag for id when messageId is undefined', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ deliveryTag: 42 }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.id).toBe('42');
    });

    it('reads body from content buffer as utf-8', async () => {
      const content = Buffer.from('{"key":"value"}');
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ content }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.body).toBe('{"key":"value"}');
    });

    it('computes receiveCount from x-delivery-count header', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ headers: { 'x-delivery-count': 3 } }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(4); // x-delivery-count + 1
    });

    it('sets receiveCount to 2 when redelivered is true and no x-delivery-count', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ redelivered: true }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(2);
    });

    it('sets receiveCount to 1 when not redelivered and no x-delivery-count', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ redelivered: false }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.receiveCount).toBe(1);
    });

    it('includes only string-valued headers in attributes', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({
          headers: {
            'x-custom-string': 'yes',
            'x-custom-number': 42,
            'x-custom-bool': true,
            'x-another-string': 'also-yes',
          },
        }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.attributes).toEqual({
        'x-custom-string': 'yes',
        'x-another-string': 'also-yes',
      });
    });

    it('returns empty attributes when headers are null', async () => {
      mockChannel.get.mockResolvedValueOnce(
        makeGetMessage({ headers: undefined }),
      ).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.attributes).toEqual({});
    });

    it('stores the raw amqp message as handle', async () => {
      const rawMsg = makeGetMessage({ messageId: 'raw-handle-test' });
      mockChannel.get.mockResolvedValueOnce(rawMsg).mockResolvedValueOnce(false);

      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const [msg] = await adapter.receive(1);
      expect(msg.handle).toBe(rawMsg);
    });

    it('passes noAck: false to channel.get', async () => {
      mockChannel.get.mockResolvedValue(false);
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      await adapter.receive(1);
      expect(mockChannel.get).toHaveBeenCalledWith('test-queue', { noAck: false });
    });
  });

  // -----------------------------------------------------------------------
  // acknowledge()
  // -----------------------------------------------------------------------

  describe('acknowledge()', () => {
    it('throws if channel is not initialised', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.acknowledge(msg)).rejects.toThrow(
        'RabbitMQ channel is not initialised. Call start() first.',
      );
    });

    it('calls channel.ack with the message handle', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.acknowledge(msg);
      expect(mockChannel.ack).toHaveBeenCalledWith(handle);
    });
  });

  // -----------------------------------------------------------------------
  // reject()
  // -----------------------------------------------------------------------

  describe('reject()', () => {
    it('throws if channel is not initialised', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.reject(msg)).rejects.toThrow(
        'RabbitMQ channel is not initialised. Call start() first.',
      );
    });

    it('calls channel.nack with requeue=true', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle };

      await adapter.reject(msg);
      expect(mockChannel.nack).toHaveBeenCalledWith(handle, false, true);
    });
  });

  // -----------------------------------------------------------------------
  // extendVisibility()
  // -----------------------------------------------------------------------

  describe('extendVisibility()', () => {
    it('is a no-op that resolves successfully', async () => {
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      const msg: QueueMessage = { id: '1', body: '', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.extendVisibility(msg, 30)).resolves.toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // deadLetter()
  // -----------------------------------------------------------------------

  describe('deadLetter()', () => {
    it('throws if channel is not initialised', async () => {
      const adapter = new RabbitMqQueueAdapter(
        baseConfig({ deadLetterExchange: 'dlx' }),
      );
      const msg: QueueMessage = { id: '1', body: 'body', attributes: {}, receiveCount: 1, handle: {} };

      await expect(adapter.deadLetter(msg, 'reason')).rejects.toThrow(
        'RabbitMQ channel is not initialised. Call start() first.',
      );
    });

    it('publishes to the dead-letter exchange and acks the message', async () => {
      const adapter = new RabbitMqQueueAdapter(
        baseConfig({ deadLetterExchange: 'dlx', deadLetterRoutingKey: 'dlq' }),
      );
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: 'msg-1', body: '{"data":1}', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'max retries exceeded');

      expect(mockChannel.publish).toHaveBeenCalledWith(
        'dlx',
        'dlq',
        expect.any(Buffer),
      );

      // Verify the published payload
      const publishedBuffer = mockChannel.publish.mock.calls[0][2] as Buffer;
      const publishedPayload = JSON.parse(publishedBuffer.toString());
      expect(publishedPayload).toEqual({
        originalBody: '{"data":1}',
        reason: 'max retries exceeded',
        messageId: 'msg-1',
      });

      expect(mockChannel.ack).toHaveBeenCalledWith(handle);
    });

    it('uses empty string as routing key when deadLetterRoutingKey is not configured', async () => {
      const adapter = new RabbitMqQueueAdapter(
        baseConfig({ deadLetterExchange: 'dlx' }),
      );
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: '1', body: 'body', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'reason');

      expect(mockChannel.publish).toHaveBeenCalledWith('dlx', '', expect.any(Buffer));
      expect(mockChannel.ack).toHaveBeenCalledWith(handle);
    });

    it('warns and acks without publishing when no deadLetterExchange is configured', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = new RabbitMqQueueAdapter(baseConfig());
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: 'msg-99', body: 'body', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'no dlx');

      expect(mockChannel.publish).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('No deadLetterExchange configured'),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('msg-99'),
      );
      expect(mockChannel.ack).toHaveBeenCalledWith(handle);

      warnSpy.mockRestore();
    });

    it('always acks the message even when publishing to DLX', async () => {
      const adapter = new RabbitMqQueueAdapter(
        baseConfig({ deadLetterExchange: 'dlx' }),
      );
      await adapter.start();

      const handle = makeGetMessage();
      const msg: QueueMessage = { id: '1', body: 'b', attributes: {}, receiveCount: 1, handle };

      await adapter.deadLetter(msg, 'reason');

      expect(mockChannel.ack).toHaveBeenCalledTimes(1);
      expect(mockChannel.ack).toHaveBeenCalledWith(handle);
    });
  });
});
