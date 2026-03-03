import type { ConsumerConfig, QueueMessage, TaskMessage, TaskResult } from '../types/index.js';
import { DefaultMessageHandler } from '../handlers/default-message-handler.js';
import { LoggingResultHandler } from '../handlers/logging-result-handler.js';
import { processTask } from './task-processor.js';
import { VisibilityHeartbeat } from './visibility-heartbeat.js';
import { ConcurrencyManager } from './concurrency-manager.js';

const DEFAULT_HEARTBEAT_INTERVAL = 15000; // 15 seconds
const DEFAULT_HEARTBEAT_EXTENSION = 30; // 30 seconds
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_CONCURRENCY = 1;
const DEFAULT_SHUTDOWN_TIMEOUT = 30000; // 30 seconds
const POLL_BACKOFF_MS = 1000; // 1 second pause when no messages

export class AgentQueueConsumer {
  private readonly config: Required<Pick<ConsumerConfig, 'queueAdapter'>> & ConsumerConfig;
  private running = false;
  private concurrency!: ConcurrencyManager;
  private inFlightTasks: Set<Promise<void>> = new Set();

  constructor(config: ConsumerConfig) {
    this.config = config;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    const concurrency = this.config.concurrency ?? DEFAULT_CONCURRENCY;
    this.concurrency = new ConcurrencyManager(concurrency);

    const adapter = this.config.queueAdapter;
    const messageHandler = this.config.messageHandler ?? new DefaultMessageHandler();
    const resultHandler = this.config.resultHandler ?? new LoggingResultHandler();

    await adapter.start();
    console.log(`[AgentQueueConsumer] Starting with concurrency=${concurrency}`);

    while (this.running) {
      try {
        if (this.concurrency.availableSlots() === 0) {
          await new Promise((resolve) => setTimeout(resolve, POLL_BACKOFF_MS));
          continue;
        }

        const messages = await adapter.receive(Math.min(10, this.concurrency.availableSlots()));
        console.log(`[AgentQueueConsumer] Received ${messages.length} message(s)`);
        if (messages.length === 0) {
          await new Promise((resolve) => setTimeout(resolve, POLL_BACKOFF_MS));
          continue;
        }

        for (const message of messages) {
          if (!this.running) break;
          const task = this.handleMessage(message, messageHandler, resultHandler);
          this.inFlightTasks.add(task);
          task.finally(() => this.inFlightTasks.delete(task));
        }
      } catch (error) {
        if (!this.running) break;
        console.error('[AgentQueueConsumer] Error in polling loop:', error);
        // Brief pause before retrying poll
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    const shutdownTimeout = this.config.shutdownTimeout ?? DEFAULT_SHUTDOWN_TIMEOUT;
    console.log(
      `[AgentQueueConsumer] Shutting down, waiting for ${this.inFlightTasks.size} in-flight task(s)`,
    );

    if (this.inFlightTasks.size > 0) {
      // Wait for in-progress tasks to complete, with timeout
      const allTasks = Promise.all(this.inFlightTasks);
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, shutdownTimeout));
      await Promise.race([allTasks, timeout]);
    }

    await this.config.queueAdapter.stop();
  }

  private async handleMessage(
    message: QueueMessage,
    messageHandler: NonNullable<ConsumerConfig['messageHandler']>,
    resultHandler: NonNullable<ConsumerConfig['resultHandler']>,
  ): Promise<void> {
    await this.concurrency.acquire();
    try {
      await this.processMessage(message, messageHandler, resultHandler);
    } finally {
      this.concurrency.release();
    }
  }

  private async processMessage(
    message: QueueMessage,
    messageHandler: NonNullable<ConsumerConfig['messageHandler']>,
    resultHandler: NonNullable<ConsumerConfig['resultHandler']>,
  ): Promise<void> {
    const adapter = this.config.queueAdapter;
    const heartbeatInterval = this.config.heartbeatInterval ?? DEFAULT_HEARTBEAT_INTERVAL;

    // Start heartbeat
    const heartbeat = new VisibilityHeartbeat(
      adapter,
      message,
      heartbeatInterval,
      DEFAULT_HEARTBEAT_EXTENSION,
    );
    heartbeat.start();

    let taskMessage: TaskMessage | undefined;

    try {
      // Parse message
      try {
        taskMessage = await messageHandler.parse(message);
      } catch (parseError) {
        heartbeat.stop();
        console.error(`[AgentQueueConsumer] Failed to parse message ${message.id}:`, parseError);
        await adapter.deadLetter(
          message,
          parseError instanceof Error ? parseError.message : String(parseError),
        );
        return;
      }

      console.log(`[AgentQueueConsumer] Processing task ${taskMessage.taskId}`);

      // Process via LLM
      const result = await processTask(taskMessage, {
        systemPrompt: this.config.systemPrompt,
        model: this.config.model,
        taskTimeout: this.config.taskTimeout,
        customTools: this.config.tools,
        agentBackend: this.config.agentBackend,
        resultValidator: this.config.resultValidator,
      });

      // Deliver result with correlation metadata
      await resultHandler.handle(result, taskMessage.correlationMetadata);

      // Acknowledge message (both completed and explicitly failed tasks)
      await adapter.acknowledge(message);

      console.log(`[AgentQueueConsumer] Task ${taskMessage.taskId} ${result.status}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const maxRetries = this.config.maxRetries ?? DEFAULT_MAX_RETRIES;

      if (message.receiveCount >= maxRetries) {
        // Exhausted retries — dead-letter the message
        console.error(
          `[AgentQueueConsumer] Dead-lettering message ${message.id} after ${message.receiveCount} attempts:`,
          error,
        );
        try {
          await adapter.deadLetter(message, errorMessage);
        } catch (dlError) {
          console.error('[AgentQueueConsumer] Failed to dead-letter message:', dlError);
        }

        // Notify result handler of permanent failure if we successfully parsed the task
        if (taskMessage) {
          try {
            const failureResult: TaskResult = {
              taskId: taskMessage.taskId,
              status: 'failed',
              reason: `Dead-lettered after ${message.receiveCount} attempts: ${errorMessage}`,
            };
            await resultHandler.handle(failureResult, taskMessage.correlationMetadata);
          } catch (resultError) {
            console.error('[AgentQueueConsumer] Failed to notify result handler:', resultError);
          }
        }
      } else {
        // Still has retries left — reject to make visible again
        console.error(
          `[AgentQueueConsumer] Rejecting message ${message.id} for retry (attempt ${message.receiveCount}/${maxRetries}):`,
          error,
        );
        try {
          await adapter.reject(message);
        } catch (rejectError) {
          console.error('[AgentQueueConsumer] Failed to reject message:', rejectError);
        }
      }
    } finally {
      heartbeat.stop();
    }
  }
}
