import { ServiceBusClient } from '@azure/service-bus';
import type { ServiceBusReceivedMessage, ServiceBusReceiver } from '@azure/service-bus';
import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export interface ServiceBusQueueAdapterConfig {
  connectionString: string;
  queueName: string;
  /** Maximum time to wait for messages in milliseconds. Default: 20000 */
  maxWaitTimeInMs?: number;
  /** Optional pre-configured client for testing */
  client?: ServiceBusClient;
}

export class ServiceBusQueueAdapter implements QueueAdapter {
  private readonly config: ServiceBusQueueAdapterConfig;
  private client: ServiceBusClient | null = null;
  private receiver: ServiceBusReceiver | null = null;

  constructor(config: ServiceBusQueueAdapterConfig) {
    this.config = config;
  }

  async start(): Promise<void> {
    this.client =
      this.config.client ?? new ServiceBusClient(this.config.connectionString);
    this.receiver = this.client.createReceiver(this.config.queueName);
  }

  async stop(): Promise<void> {
    try {
      await this.receiver?.close();
    } catch {
      // ignore close errors
    }
    this.receiver = null;

    try {
      await this.client?.close();
    } catch {
      // ignore close errors
    }
    this.client = null;
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    if (!this.receiver) {
      throw new Error('ServiceBusQueueAdapter not started. Call start() first.');
    }

    const messages = await this.receiver.receiveMessages(maxMessages, {
      maxWaitTimeInMs: this.config.maxWaitTimeInMs ?? 20000,
    });

    return messages.map((msg) => ({
      id: String(msg.messageId ?? msg.sequenceNumber?.toString() ?? ''),
      body: typeof msg.body === 'string' ? msg.body : JSON.stringify(msg.body),
      attributes: msg.applicationProperties
        ? Object.fromEntries(
            Object.entries(msg.applicationProperties).map(([key, value]) => [
              key,
              String(value),
            ]),
          )
        : {},
      receiveCount: (msg.deliveryCount ?? 0) + 1,
      handle: msg as ServiceBusReceivedMessage,
    }));
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    if (!this.receiver) {
      throw new Error('ServiceBusQueueAdapter not started. Call start() first.');
    }

    await this.receiver.completeMessage(
      message.handle as ServiceBusReceivedMessage,
    );
  }

  async reject(message: QueueMessage): Promise<void> {
    if (!this.receiver) {
      throw new Error('ServiceBusQueueAdapter not started. Call start() first.');
    }

    await this.receiver.abandonMessage(
      message.handle as ServiceBusReceivedMessage,
    );
  }

  async extendVisibility(message: QueueMessage, _seconds: number): Promise<void> {
    if (!this.receiver) {
      throw new Error('ServiceBusQueueAdapter not started. Call start() first.');
    }

    // Note: Azure Service Bus renewMessageLock renews by the queue's configured
    // lock duration. The _seconds parameter is ignored.
    await this.receiver.renewMessageLock(
      message.handle as ServiceBusReceivedMessage,
    );
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    if (!this.receiver) {
      throw new Error('ServiceBusQueueAdapter not started. Call start() first.');
    }

    await this.receiver.deadLetterMessage(
      message.handle as ServiceBusReceivedMessage,
      {
        deadLetterReason: reason,
        deadLetterErrorDescription: 'Dead lettered by agent-queue-consumer',
      },
    );
  }
}
