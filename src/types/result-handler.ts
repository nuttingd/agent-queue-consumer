import { TaskResult } from './task-result.js';

export interface ResultHandler {
  handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void>;
}
