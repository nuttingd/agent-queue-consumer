import { describe, it, expect } from 'vitest';
import type { MessageHandler, QueueMessage } from '../../types/index.js';

export interface MessageHandlerContractOptions {
  /** Factory that creates a fresh MessageHandler instance for each test. */
  createInstance: () => MessageHandler | Promise<MessageHandler>;
  /** Returns a QueueMessage whose body the handler should parse successfully. */
  createValidMessage: () => QueueMessage;
  /** Returns a QueueMessage whose body should cause parse to throw. */
  createInvalidMessage: () => QueueMessage;
}

export function describeMessageHandler(options: MessageHandlerContractOptions): void {
  describe('MessageHandler contract', () => {
    it('parse returns a valid TaskMessage with taskId and prompt', async () => {
      const handler = await options.createInstance();
      const message = options.createValidMessage();

      const taskMessage = await handler.parse(message);

      expect(taskMessage).toBeDefined();
      expect(typeof taskMessage.taskId).toBe('string');
      expect(taskMessage.taskId.length).toBeGreaterThan(0);
      expect(typeof taskMessage.prompt).toBe('string');
      expect(taskMessage.prompt.length).toBeGreaterThan(0);
    });

    it('parse returns correlationMetadata defaulting to an object', async () => {
      const handler = await options.createInstance();
      const message = options.createValidMessage();

      const taskMessage = await handler.parse(message);

      expect(taskMessage.correlationMetadata).toBeDefined();
      expect(typeof taskMessage.correlationMetadata).toBe('object');
      expect(taskMessage.correlationMetadata).not.toBeNull();
    });

    it('parse throws on invalid body', async () => {
      const handler = await options.createInstance();
      const message = options.createInvalidMessage();

      await expect(handler.parse(message)).rejects.toThrow();
    });
  });
}
