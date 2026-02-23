import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---- Hoisted mocks for @google-cloud/pubsub ----
// vi.hoisted() ensures these are available when the vi.mock factory runs (which is hoisted).

const {
  mockPull,
  mockAcknowledge,
  mockModifyAckDeadline,
  mockSubClientClose,
  MockSubscriberClient,
  mockPublishMessage,
  mockTopic,
  mockPubSubClose,
  MockPubSub,
} = vi.hoisted(() => {
  const mockPull = vi.fn();
  const mockAcknowledge = vi.fn();
  const mockModifyAckDeadline = vi.fn();
  const mockSubClientClose = vi.fn();

  const MockSubscriberClient = vi.fn().mockImplementation(() => ({
    pull: mockPull,
    acknowledge: mockAcknowledge,
    modifyAckDeadline: mockModifyAckDeadline,
    close: mockSubClientClose,
  }));

  const mockPublishMessage = vi.fn();
  const mockTopic = vi.fn().mockReturnValue({ publishMessage: mockPublishMessage });
  const mockPubSubClose = vi.fn();

  const MockPubSub = vi.fn().mockImplementation(() => ({
    topic: mockTopic,
    close: mockPubSubClose,
  }));

  return {
    mockPull,
    mockAcknowledge,
    mockModifyAckDeadline,
    mockSubClientClose,
    MockSubscriberClient,
    mockPublishMessage,
    mockTopic,
    mockPubSubClose,
    MockPubSub,
  };
});

vi.mock('@google-cloud/pubsub', () => ({
  PubSub: MockPubSub,
  v1: {
    SubscriberClient: MockSubscriberClient,
  },
}));

import { PubSubQueueAdapter } from '../../../src/adapters/gcp-pubsub/pubsub-queue-adapter.js';
import type { QueueMessage } from '../../../src/types/index.js';

describe('PubSubQueueAdapter', () => {
  const baseConfig = {
    projectId: 'test-project',
    subscriptionName: 'test-subscription',
  };

  const formattedSubscription = 'projects/test-project/subscriptions/test-subscription';

  let adapter: PubSubQueueAdapter;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPull.mockResolvedValue([{ receivedMessages: [] }]);
    mockAcknowledge.mockResolvedValue(undefined);
    mockModifyAckDeadline.mockResolvedValue(undefined);
    mockSubClientClose.mockResolvedValue(undefined);
    mockPublishMessage.mockResolvedValue(undefined);
    mockPubSubClose.mockResolvedValue(undefined);
  });

  // ---- constructor ----

  describe('constructor', () => {
    it('creates a v1.SubscriberClient when subscriberClient is not provided', () => {
      adapter = new PubSubQueueAdapter(baseConfig);
      expect(MockSubscriberClient).toHaveBeenCalledWith({ projectId: 'test-project' });
    });

    it('uses the provided subscriberClient when given in config', () => {
      const customClient = {
        pull: vi.fn(),
        acknowledge: vi.fn(),
        modifyAckDeadline: vi.fn(),
        close: vi.fn(),
      };

      MockSubscriberClient.mockClear();
      adapter = new PubSubQueueAdapter({ ...baseConfig, subscriberClient: customClient });

      // Should NOT create a new SubscriberClient
      expect(MockSubscriberClient).not.toHaveBeenCalled();
    });

    it('formats the subscription path correctly', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);

      mockPull.mockResolvedValue([{ receivedMessages: [] }]);
      await adapter.receive(1);

      expect(mockPull).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        maxMessages: 1,
      });
    });
  });

  // ---- start() ----

  describe('start()', () => {
    it('resolves without error (no-op)', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);
      await expect(adapter.start()).resolves.toBeUndefined();
    });
  });

  // ---- stop() ----

  describe('stop()', () => {
    it('calls subClient.close()', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);
      await adapter.stop();
      expect(mockSubClientClose).toHaveBeenCalledOnce();
    });

    it('calls pubsubClient.close() if pubsubClient was created', async () => {
      adapter = new PubSubQueueAdapter({
        ...baseConfig,
        deadLetterTopicName: 'dead-letter-topic',
      });

      // Force pubsubClient to be created by calling deadLetter
      const message: QueueMessage = {
        id: 'msg-1',
        body: '{"some":"data"}',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-1', subscription: formattedSubscription },
      };

      await adapter.deadLetter(message, 'some reason');
      MockPubSub.mockClear();

      await adapter.stop();

      expect(mockSubClientClose).toHaveBeenCalledOnce();
      expect(mockPubSubClose).toHaveBeenCalledOnce();
    });

    it('does not call pubsubClient.close() if pubsubClient was never created', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);
      await adapter.stop();

      expect(mockSubClientClose).toHaveBeenCalledOnce();
      expect(mockPubSubClose).not.toHaveBeenCalled();
    });
  });

  // ---- receive() ----

  describe('receive()', () => {
    beforeEach(() => {
      adapter = new PubSubQueueAdapter(baseConfig);
    });

    it('calls subClient.pull with correct subscription and maxMessages', async () => {
      mockPull.mockResolvedValue([{ receivedMessages: [] }]);
      await adapter.receive(5);

      expect(mockPull).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        maxMessages: 5,
      });
    });

    it('returns an empty array when response has no receivedMessages', async () => {
      mockPull.mockResolvedValue([{ receivedMessages: [] }]);
      const result = await adapter.receive(10);
      expect(result).toEqual([]);
    });

    it('returns an empty array when receivedMessages is undefined', async () => {
      mockPull.mockResolvedValue([{}]);
      const result = await adapter.receive(10);
      expect(result).toEqual([]);
    });

    it('maps received messages correctly', async () => {
      const dataBuffer = Buffer.from('hello world');
      mockPull.mockResolvedValue([
        {
          receivedMessages: [
            {
              ackId: 'ack-123',
              deliveryAttempt: 3,
              message: {
                messageId: 'msg-456',
                data: dataBuffer,
                attributes: { key1: 'val1', key2: 'val2' },
              },
            },
          ],
        },
      ]);

      const result = await adapter.receive(10);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: 'msg-456',
        body: 'hello world',
        attributes: { key1: 'val1', key2: 'val2' },
        receiveCount: 3,
        handle: { ackId: 'ack-123', subscription: formattedSubscription },
      });
    });

    it('handles missing optional fields with defaults', async () => {
      mockPull.mockResolvedValue([
        {
          receivedMessages: [
            {
              ackId: 'ack-789',
              // no deliveryAttempt
              message: {
                // no messageId
                // no data
                // no attributes
              },
            },
          ],
        },
      ]);

      const result = await adapter.receive(1);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        id: '',
        body: '',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-789', subscription: formattedSubscription },
      });
    });

    it('maps multiple messages in a single response', async () => {
      mockPull.mockResolvedValue([
        {
          receivedMessages: [
            {
              ackId: 'ack-a',
              deliveryAttempt: 1,
              message: {
                messageId: 'msg-a',
                data: Buffer.from('first'),
                attributes: {},
              },
            },
            {
              ackId: 'ack-b',
              deliveryAttempt: 2,
              message: {
                messageId: 'msg-b',
                data: Buffer.from('second'),
                attributes: { env: 'test' },
              },
            },
          ],
        },
      ]);

      const result = await adapter.receive(10);

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('msg-a');
      expect(result[0].body).toBe('first');
      expect(result[1].id).toBe('msg-b');
      expect(result[1].body).toBe('second');
      expect(result[1].attributes).toEqual({ env: 'test' });
    });
  });

  // ---- acknowledge() ----

  describe('acknowledge()', () => {
    it('calls subClient.acknowledge with the ackId and subscription from the message handle', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);

      const message: QueueMessage = {
        id: 'msg-1',
        body: 'test body',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-abc', subscription: formattedSubscription },
      };

      await adapter.acknowledge(message);

      expect(mockAcknowledge).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        ackIds: ['ack-abc'],
      });
    });
  });

  // ---- reject() ----

  describe('reject()', () => {
    it('calls subClient.modifyAckDeadline with ackDeadlineSeconds: 0', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);

      const message: QueueMessage = {
        id: 'msg-2',
        body: 'test body',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-def', subscription: formattedSubscription },
      };

      await adapter.reject(message);

      expect(mockModifyAckDeadline).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        ackIds: ['ack-def'],
        ackDeadlineSeconds: 0,
      });
    });
  });

  // ---- extendVisibility() ----

  describe('extendVisibility()', () => {
    it('calls subClient.modifyAckDeadline with the given seconds', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);

      const message: QueueMessage = {
        id: 'msg-3',
        body: 'test body',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-ghi', subscription: formattedSubscription },
      };

      await adapter.extendVisibility(message, 120);

      expect(mockModifyAckDeadline).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        ackIds: ['ack-ghi'],
        ackDeadlineSeconds: 120,
      });
    });

    it('passes different visibility seconds correctly', async () => {
      adapter = new PubSubQueueAdapter(baseConfig);

      const message: QueueMessage = {
        id: 'msg-4',
        body: 'body',
        attributes: {},
        receiveCount: 1,
        handle: { ackId: 'ack-jkl', subscription: formattedSubscription },
      };

      await adapter.extendVisibility(message, 30);

      expect(mockModifyAckDeadline).toHaveBeenCalledWith({
        subscription: formattedSubscription,
        ackIds: ['ack-jkl'],
        ackDeadlineSeconds: 30,
      });
    });
  });

  // ---- deadLetter() ----

  describe('deadLetter()', () => {
    describe('with dead-letter topic configured', () => {
      const configWithDlt = {
        ...baseConfig,
        deadLetterTopicName: 'dead-letter-topic',
      };

      const message: QueueMessage = {
        id: 'msg-dl-1',
        body: '{"task":"fail"}',
        attributes: { source: 'test' },
        receiveCount: 5,
        handle: { ackId: 'ack-dl-1', subscription: formattedSubscription },
      };

      it('creates PubSub client lazily on first call', async () => {
        adapter = new PubSubQueueAdapter(configWithDlt);

        expect(MockPubSub).not.toHaveBeenCalled();

        await adapter.deadLetter(message, 'max retries exceeded');

        expect(MockPubSub).toHaveBeenCalledWith({ projectId: 'test-project' });
      });

      it('reuses the PubSub client on subsequent calls', async () => {
        adapter = new PubSubQueueAdapter(configWithDlt);

        await adapter.deadLetter(message, 'reason 1');
        await adapter.deadLetter(message, 'reason 2');

        // PubSub constructor should only be called once
        expect(MockPubSub).toHaveBeenCalledTimes(1);
      });

      it('publishes to the dead-letter topic with original body, reason, and messageId', async () => {
        adapter = new PubSubQueueAdapter(configWithDlt);

        await adapter.deadLetter(message, 'processing error');

        expect(mockTopic).toHaveBeenCalledWith('dead-letter-topic');
        expect(mockPublishMessage).toHaveBeenCalledWith({
          json: {
            originalBody: '{"task":"fail"}',
            reason: 'processing error',
            messageId: 'msg-dl-1',
          },
        });
      });

      it('acknowledges the message after publishing to dead-letter topic', async () => {
        adapter = new PubSubQueueAdapter(configWithDlt);

        await adapter.deadLetter(message, 'error reason');

        expect(mockAcknowledge).toHaveBeenCalledWith({
          subscription: formattedSubscription,
          ackIds: ['ack-dl-1'],
        });

        // Ensure publish happened before acknowledge
        const publishOrder = mockPublishMessage.mock.invocationCallOrder[0];
        const ackOrder = mockAcknowledge.mock.invocationCallOrder[0];
        expect(publishOrder).toBeLessThan(ackOrder);
      });
    });

    describe('without dead-letter topic configured', () => {
      const message: QueueMessage = {
        id: 'msg-no-dl',
        body: '{"task":"orphan"}',
        attributes: {},
        receiveCount: 3,
        handle: { ackId: 'ack-no-dl', subscription: formattedSubscription },
      };

      it('logs a warning', async () => {
        adapter = new PubSubQueueAdapter(baseConfig);
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await adapter.deadLetter(message, 'no DLT');

        expect(warnSpy).toHaveBeenCalledWith(
          `No dead-letter topic configured; acknowledging message msg-no-dl without dead-lettering.`,
        );

        warnSpy.mockRestore();
      });

      it('acknowledges the message without publishing', async () => {
        adapter = new PubSubQueueAdapter(baseConfig);
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await adapter.deadLetter(message, 'no DLT');

        expect(mockAcknowledge).toHaveBeenCalledWith({
          subscription: formattedSubscription,
          ackIds: ['ack-no-dl'],
        });
        expect(mockPublishMessage).not.toHaveBeenCalled();

        warnSpy.mockRestore();
      });

      it('does not create a PubSub client', async () => {
        adapter = new PubSubQueueAdapter(baseConfig);
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

        await adapter.deadLetter(message, 'no DLT');

        expect(MockPubSub).not.toHaveBeenCalled();

        warnSpy.mockRestore();
      });
    });
  });
});
