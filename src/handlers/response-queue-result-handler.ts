import type { ResultHandler, TaskResult } from '../types/index.js';

export type SendFunction = (body: string) => Promise<void>;

export class ResponseQueueResultHandler implements ResultHandler {
  constructor(private readonly send: SendFunction) {}

  async handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void> {
    const payload = JSON.stringify({ result, correlationMetadata });
    try {
      await this.send(payload);
    } catch (error) {
      console.error(
        `[ResponseQueueResultHandler] Failed to send result for task ${result.taskId}:`,
        error,
      );
      // Swallow error per spec -- transient queue errors should not crash the consumer
    }
  }
}
