import { TaskResult } from './task-result.js';

export interface ResultHandler {
  handle(result: TaskResult, stitchingMetadata: Record<string, unknown>): Promise<void>;
}
