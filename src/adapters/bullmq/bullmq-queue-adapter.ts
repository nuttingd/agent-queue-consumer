import { Worker, Queue } from 'bullmq';
import type { Job, ConnectionOptions } from 'bullmq';
import { randomUUID } from 'node:crypto';
import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export interface BullMqQueueAdapterConfig {
  queueName: string;
  connection: ConnectionOptions;
  /** Lock duration in milliseconds. Default: 30000 */
  lockDuration?: number;
  /** Stalled interval in milliseconds. Default: 30000 */
  stalledInterval?: number;
  /** Seconds to block waiting for a job. Default: 5 */
  drainDelay?: number;
  /** Separate queue name for dead-lettered jobs */
  deadLetterQueueName?: string;
  /** Pre-configured Worker for testing */
  worker?: Worker;
}

export class BullMqQueueAdapter implements QueueAdapter {
  private readonly worker: Worker;
  private readonly queue: Queue;
  private readonly dlqQueue: Queue | undefined;

  constructor(config: BullMqQueueAdapterConfig) {
    this.worker =
      config.worker ??
      new Worker(config.queueName, null, {
        autorun: false,
        connection: config.connection,
        lockDuration: config.lockDuration ?? 30000,
        stalledInterval: config.stalledInterval ?? 30000,
        drainDelay: config.drainDelay ?? 5,
      });

    this.queue = new Queue(config.queueName, { connection: config.connection });

    if (config.deadLetterQueueName) {
      this.dlqQueue = new Queue(config.deadLetterQueueName, {
        connection: config.connection,
      });
    }
  }

  async start(): Promise<void> {
    await this.worker.waitUntilReady();
  }

  async stop(): Promise<void> {
    await this.worker.close();
    await this.queue.close();

    if (this.dlqQueue) {
      await this.dlqQueue.close();
    }
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    const messages: QueueMessage[] = [];

    for (let i = 0; i < maxMessages; i++) {
      const token = randomUUID();
      const job = await this.worker.getNextJob(token);

      if (!job) {
        break;
      }

      messages.push({
        id: job.id ?? '',
        body: typeof job.data === 'string' ? job.data : JSON.stringify(job.data),
        attributes: { jobName: job.name },
        receiveCount: job.attemptsMade,
        handle: { job, token },
      });
    }

    return messages;
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    const { job, token } = message.handle as { job: Job; token: string };
    await job.moveToCompleted('completed', token, false);
  }

  async reject(message: QueueMessage): Promise<void> {
    const { job, token } = message.handle as { job: Job; token: string };
    await job.moveToFailed(new Error('rejected'), token, false);
  }

  async extendVisibility(message: QueueMessage, seconds: number): Promise<void> {
    const { job, token } = message.handle as { job: Job; token: string };
    await job.extendLock(token, seconds * 1000);
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    const { job, token } = message.handle as { job: Job; token: string };

    if (this.dlqQueue) {
      await this.dlqQueue.add('dead-letter', {
        originalJobId: job.id,
        originalData: job.data,
        reason,
      });
    } else {
      console.warn(
        `No dead-letter queue configured; job ${job.id} moved to failed with reason: ${reason}`,
      );
    }

    await job.moveToFailed(new Error(reason), token, false);
  }
}
