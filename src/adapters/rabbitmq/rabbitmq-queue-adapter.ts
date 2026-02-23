import * as amqp from 'amqplib';
import type { QueueAdapter } from '../../types/queue-adapter.js';
import type { QueueMessage } from '../../types/queue-message.js';

export interface RabbitMqQueueAdapterConfig {
  /** AMQP connection URL */
  url: string;
  /** Queue to consume from */
  queueName: string;
  /** Channel prefetch count (default: 1) */
  prefetch?: number;
  /** Exchange to publish dead-lettered messages to */
  deadLetterExchange?: string;
  /** Routing key for dead-letter exchange (default: '') */
  deadLetterRoutingKey?: string;
  /** AMQP heartbeat interval in seconds (default: 60) */
  heartbeat?: number;
  /** Pre-configured connection for testing */
  connection?: amqp.ChannelModel;
}

export class RabbitMqQueueAdapter implements QueueAdapter {
  private readonly config: RabbitMqQueueAdapterConfig;
  private connection: amqp.ChannelModel | null = null;
  private channel: amqp.Channel | null = null;

  constructor(config: RabbitMqQueueAdapterConfig) {
    this.config = config;
  }

  async start(): Promise<void> {
    this.connection = this.config.connection
      ?? await amqp.connect(this.config.url, { heartbeat: this.config.heartbeat ?? 60 });

    this.connection.on('error', (err: Error) => {
      console.error('RabbitMQ connection error:', err.message);
    });

    this.connection.on('close', () => {
      console.warn('RabbitMQ connection closed');
    });

    this.channel = await this.connection.createChannel();

    this.channel.on('error', (err: Error) => {
      console.error('RabbitMQ channel error:', err.message);
    });

    this.channel.on('close', () => {
      console.warn('RabbitMQ channel closed');
    });

    await this.channel.prefetch(this.config.prefetch ?? 1);
  }

  async stop(): Promise<void> {
    try {
      await this.channel?.close();
    } catch {
      // Ignore errors during channel close
    } finally {
      this.channel = null;
    }

    try {
      await this.connection?.close();
    } catch {
      // Ignore errors during connection close
    } finally {
      this.connection = null;
    }
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    if (!this.channel) {
      throw new Error('RabbitMQ channel is not initialised. Call start() first.');
    }

    const messages: QueueMessage[] = [];

    for (let i = 0; i < maxMessages; i++) {
      const msg = await this.channel.get(this.config.queueName, { noAck: false });

      if (msg === false) {
        break;
      }

      const xDeliveryCount = msg.properties.headers?.['x-delivery-count'];
      const receiveCount = typeof xDeliveryCount === 'number'
        ? xDeliveryCount + 1
        : msg.fields.redelivered ? 2 : 1;

      const attributes: Record<string, string> = {};
      if (msg.properties.headers) {
        for (const [key, value] of Object.entries(msg.properties.headers)) {
          if (typeof value === 'string') {
            attributes[key] = value;
          }
        }
      }

      messages.push({
        id: msg.properties.messageId ?? msg.fields.deliveryTag.toString(),
        body: msg.content.toString('utf8'),
        attributes,
        receiveCount,
        handle: msg,
      });
    }

    return messages;
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    if (!this.channel) {
      throw new Error('RabbitMQ channel is not initialised. Call start() first.');
    }

    this.channel.ack(message.handle as amqp.GetMessage);
  }

  async reject(message: QueueMessage): Promise<void> {
    if (!this.channel) {
      throw new Error('RabbitMQ channel is not initialised. Call start() first.');
    }

    this.channel.nack(message.handle as amqp.GetMessage, false, true);
  }

  async extendVisibility(_message: QueueMessage, _seconds: number): Promise<void> {
    // No-op: RabbitMQ has no visibility timeout concept
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    if (!this.channel) {
      throw new Error('RabbitMQ channel is not initialised. Call start() first.');
    }

    if (this.config.deadLetterExchange) {
      this.channel.publish(
        this.config.deadLetterExchange,
        this.config.deadLetterRoutingKey ?? '',
        Buffer.from(JSON.stringify({
          originalBody: message.body,
          reason,
          messageId: message.id,
        })),
      );
    } else {
      console.warn(
        `No deadLetterExchange configured; acknowledging message ${message.id} without dead-lettering`,
      );
    }

    this.channel.ack(message.handle as amqp.GetMessage);
  }
}
