import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export interface QueueAdapterContractOptions {
  /** Factory that creates a fresh QueueAdapter instance for each test. */
  createInstance: () => QueueAdapter | Promise<QueueAdapter>;
  /** Optional teardown to clean up resources after each test. */
  teardown?: (instance: QueueAdapter) => void | Promise<void>;
  /**
   * Optional helper to enqueue a message into the adapter under test.
   * Contract tests that require pre-existing messages will be skipped
   * if this is not provided.
   */
  enqueueMessage?: (body: string) => Promise<void>;
}

export function describeQueueAdapter(options: QueueAdapterContractOptions): void {
  describe('QueueAdapter contract', () => {
    let adapter: QueueAdapter;

    beforeEach(async () => {
      adapter = await options.createInstance();
      await adapter.start();
    });

    afterEach(async () => {
      await adapter.stop();
      if (options.teardown) {
        await options.teardown(adapter);
      }
    });

    it('receive returns empty array when no messages', async () => {
      const messages = await adapter.receive(10);

      expect(messages).toEqual([]);
    });

    it('receive returns messages up to maxMessages', async () => {
      if (!options.enqueueMessage) {
        return; // skip: adapter does not support test-setup enqueue
      }

      await options.enqueueMessage('message-1');
      await options.enqueueMessage('message-2');
      await options.enqueueMessage('message-3');

      const batch = await adapter.receive(2);

      expect(batch).toHaveLength(2);
      expect(batch[0]).toMatchObject({
        id: expect.any(String),
        body: expect.any(String),
        receiveCount: expect.any(Number),
      });
    });

    it('acknowledge removes message', async () => {
      if (!options.enqueueMessage) {
        return;
      }

      await options.enqueueMessage('to-be-acked');

      const [message] = await adapter.receive(1);
      await adapter.acknowledge(message);

      // After ack, message should not be available for receive
      const remaining = await adapter.receive(10);
      const found = remaining.find((m: QueueMessage) => m.id === message.id);
      expect(found).toBeUndefined();
    });

    it('acknowledge is idempotent', async () => {
      if (!options.enqueueMessage) {
        return;
      }

      await options.enqueueMessage('double-ack');

      const [message] = await adapter.receive(1);
      await adapter.acknowledge(message);

      // Second acknowledge should not throw
      await expect(adapter.acknowledge(message)).resolves.toBeUndefined();
    });

    it('reject makes message available again', async () => {
      if (!options.enqueueMessage) {
        return;
      }

      await options.enqueueMessage('to-be-rejected');

      const [message] = await adapter.receive(1);
      await adapter.reject(message);

      // After reject, the message should be receivable again
      const messages = await adapter.receive(10);
      expect(messages.length).toBeGreaterThanOrEqual(1);

      const redelivered = messages.find((m: QueueMessage) => m.body === message.body);
      expect(redelivered).toBeDefined();
    });

    it('extendVisibility does not throw for valid message', async () => {
      if (!options.enqueueMessage) {
        return;
      }

      await options.enqueueMessage('extend-me');

      const [message] = await adapter.receive(1);

      await expect(adapter.extendVisibility(message, 30)).resolves.toBeUndefined();
    });

    it('deadLetter moves message out of queue', async () => {
      if (!options.enqueueMessage) {
        return;
      }

      await options.enqueueMessage('dead-letter-me');

      const [message] = await adapter.receive(1);
      await adapter.deadLetter(message, 'test: exceeded retry limit');

      // After dead-lettering, the message should not be available for receive
      const remaining = await adapter.receive(10);
      const found = remaining.find((m: QueueMessage) => m.id === message.id);
      expect(found).toBeUndefined();
    });

    it('start is safe to call multiple times', async () => {
      // adapter.start() was already called in beforeEach; calling again should not throw
      await expect(adapter.start()).resolves.toBeUndefined();
    });

    it('stop is safe to call multiple times', async () => {
      await adapter.stop();

      // Second stop should not throw
      await expect(adapter.stop()).resolves.toBeUndefined();
    });
  });
}
