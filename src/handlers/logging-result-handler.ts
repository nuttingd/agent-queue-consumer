import type { ResultHandler, TaskResult } from '../types/index.js';

export class LoggingResultHandler implements ResultHandler {
  async handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void> {
    const logData = {
      taskId: result.taskId,
      status: result.status,
      ...(result.status === 'completed' ? { result: result.result } : { reason: result.reason }),
      correlationMetadata,
    };
    console.log(`[AgentQueueConsumer] Task ${result.status}:`, JSON.stringify(logData));
  }
}
