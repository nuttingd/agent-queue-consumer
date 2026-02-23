import {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  ChangeMessageVisibilityCommand,
  SendMessageCommand,
  MessageSystemAttributeName,
} from '@aws-sdk/client-sqs';
import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export interface SqsQueueAdapterConfig {
  queueUrl: string;
  region?: string;
  deadLetterQueueUrl?: string;
  /** Long-poll duration in seconds. Default: 20 */
  waitTimeSeconds?: number;
  /** Default visibility timeout in seconds. Default: 30 */
  visibilityTimeout?: number;
  /** Optional pre-configured client for testing */
  client?: SQSClient;
}

export class SqsQueueAdapter implements QueueAdapter {
  private readonly client: SQSClient;
  private readonly config: SqsQueueAdapterConfig;

  constructor(config: SqsQueueAdapterConfig) {
    this.config = config;
    this.client = config.client ?? new SQSClient({ region: config.region ?? 'us-east-1' });
  }

  async start(): Promise<void> {
    // No-op: SQS is serverless and requires no startup
  }

  async stop(): Promise<void> {
    this.client.destroy();
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    const command = new ReceiveMessageCommand({
      QueueUrl: this.config.queueUrl,
      MaxNumberOfMessages: Math.min(maxMessages, 10),
      WaitTimeSeconds: this.config.waitTimeSeconds ?? 20,
      MessageSystemAttributeNames: [MessageSystemAttributeName.ApproximateReceiveCount],
    });

    const response = await this.client.send(command);

    if (!response.Messages) {
      return [];
    }

    return response.Messages.map((msg) => ({
      id: msg.MessageId ?? '',
      body: msg.Body ?? '',
      attributes: msg.Attributes ?? {},
      receiveCount: parseInt(msg.Attributes?.ApproximateReceiveCount ?? '0', 10),
      handle: msg.ReceiptHandle,
    }));
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    const command = new DeleteMessageCommand({
      QueueUrl: this.config.queueUrl,
      ReceiptHandle: message.handle as string,
    });

    await this.client.send(command);
  }

  async reject(message: QueueMessage): Promise<void> {
    const command = new ChangeMessageVisibilityCommand({
      QueueUrl: this.config.queueUrl,
      ReceiptHandle: message.handle as string,
      VisibilityTimeout: 0,
    });

    await this.client.send(command);
  }

  async extendVisibility(message: QueueMessage, seconds: number): Promise<void> {
    const command = new ChangeMessageVisibilityCommand({
      QueueUrl: this.config.queueUrl,
      ReceiptHandle: message.handle as string,
      VisibilityTimeout: seconds,
    });

    await this.client.send(command);
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    if (this.config.deadLetterQueueUrl) {
      const sendCommand = new SendMessageCommand({
        QueueUrl: this.config.deadLetterQueueUrl,
        MessageBody: JSON.stringify({
          originalBody: message.body,
          reason,
          messageId: message.id,
        }),
      });

      await this.client.send(sendCommand);
    }

    const deleteCommand = new DeleteMessageCommand({
      QueueUrl: this.config.queueUrl,
      ReceiptHandle: message.handle as string,
    });

    await this.client.send(deleteCommand);
  }
}
