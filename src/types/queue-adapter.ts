import { QueueMessage } from './queue-message.js';

export interface QueueAdapter {
  receive(maxMessages: number): Promise<QueueMessage[]>;
  acknowledge(message: QueueMessage): Promise<void>;
  reject(message: QueueMessage): Promise<void>;
  extendVisibility(message: QueueMessage, seconds: number): Promise<void>;
  deadLetter(message: QueueMessage, reason: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}
