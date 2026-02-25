import type { ResultHandler, TaskResult } from '../../types/index.js';

export class RecordingResultHandler implements ResultHandler {
  public handled: Array<{
    result: TaskResult;
    correlationMetadata: Record<string, unknown>;
  }> = [];

  async handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void> {
    this.handled.push({ result, correlationMetadata });
  }
}
