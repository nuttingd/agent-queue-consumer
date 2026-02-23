import { PubSub, v1 } from '@google-cloud/pubsub';
import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export interface PubSubQueueAdapterConfig {
  projectId: string;
  subscriptionName: string;
  /** Topic to publish dead-lettered messages to */
  deadLetterTopicName?: string;
  /** Pre-configured v1.SubscriberClient for testing (use object type to avoid complex generics) */
  subscriberClient?: object;
}

interface PubSubMessageHandle {
  ackId: string;
  subscription: string;
}

export class PubSubQueueAdapter implements QueueAdapter {
  private readonly config: PubSubQueueAdapterConfig;
  private readonly subClient: InstanceType<typeof v1.SubscriberClient>;
  private readonly formattedSubscription: string;
  private pubsubClient: PubSub | null = null;

  constructor(config: PubSubQueueAdapterConfig) {
    this.config = config;
    this.subClient = (config.subscriberClient as InstanceType<typeof v1.SubscriberClient>) ??
      new v1.SubscriberClient({ projectId: config.projectId });
    this.formattedSubscription =
      `projects/${config.projectId}/subscriptions/${config.subscriptionName}`;
  }

  async start(): Promise<void> {
    // No-op: v1.SubscriberClient lazily connects on first call
  }

  async stop(): Promise<void> {
    await this.subClient.close();

    if (this.pubsubClient) {
      await this.pubsubClient.close();
      this.pubsubClient = null;
    }
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    const [response] = await this.subClient.pull({
      subscription: this.formattedSubscription,
      maxMessages,
    });

    if (!response.receivedMessages || response.receivedMessages.length === 0) {
      return [];
    }

    return response.receivedMessages.map((msg) => ({
      id: msg.message?.messageId ?? '',
      body: Buffer.from(msg.message?.data ?? '').toString('utf-8'),
      attributes: (msg.message?.attributes as Record<string, string>) ?? {},
      receiveCount: msg.deliveryAttempt ?? 1,
      handle: { ackId: msg.ackId!, subscription: this.formattedSubscription } as PubSubMessageHandle,
    }));
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    const { ackId, subscription } = message.handle as PubSubMessageHandle;

    await this.subClient.acknowledge({
      subscription,
      ackIds: [ackId],
    });
  }

  async reject(message: QueueMessage): Promise<void> {
    const { ackId, subscription } = message.handle as PubSubMessageHandle;

    await this.subClient.modifyAckDeadline({
      subscription,
      ackIds: [ackId],
      ackDeadlineSeconds: 0,
    });
  }

  async extendVisibility(message: QueueMessage, seconds: number): Promise<void> {
    const { ackId, subscription } = message.handle as PubSubMessageHandle;

    await this.subClient.modifyAckDeadline({
      subscription,
      ackIds: [ackId],
      ackDeadlineSeconds: seconds,
    });
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    if (this.config.deadLetterTopicName) {
      if (!this.pubsubClient) {
        this.pubsubClient = new PubSub({ projectId: this.config.projectId });
      }

      const topic = this.pubsubClient.topic(this.config.deadLetterTopicName);
      await topic.publishMessage({
        json: {
          originalBody: message.body,
          reason,
          messageId: message.id,
        },
      });

      await this.acknowledge(message);
    } else {
      console.warn(
        `No dead-letter topic configured; acknowledging message ${message.id} without dead-lettering.`,
      );
      await this.acknowledge(message);
    }
  }
}
