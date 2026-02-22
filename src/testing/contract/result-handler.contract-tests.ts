import { describe, it, expect, afterEach } from 'vitest';
import type { ResultHandler, TaskResult } from '../../types/index.js';

export interface ResultHandlerContractOptions {
  /** Factory that creates a fresh ResultHandler instance for each test. */
  createInstance: () => ResultHandler | Promise<ResultHandler>;
  /** Optional teardown to clean up resources after each test. */
  teardown?: (instance: ResultHandler) => void | Promise<void>;
}

export function describeResultHandler(options: ResultHandlerContractOptions): void {
  describe('ResultHandler contract', () => {
    let handler: ResultHandler;

    afterEach(async () => {
      if (options.teardown) {
        await options.teardown(handler);
      }
    });

    it('handles completed status without throwing', async () => {
      handler = await options.createInstance();

      const result: TaskResult = {
        taskId: 'task-completed-1',
        status: 'completed',
        result: 'Task finished successfully',
      };

      await expect(handler.handle(result, { correlationId: 'corr-1' })).resolves.toBeUndefined();
    });

    it('handles failed status without throwing', async () => {
      handler = await options.createInstance();

      const result: TaskResult = {
        taskId: 'task-failed-1',
        status: 'failed',
        reason: 'Something went wrong',
      };

      await expect(handler.handle(result, { correlationId: 'corr-2' })).resolves.toBeUndefined();
    });

    it('handles concurrent calls', async () => {
      handler = await options.createInstance();

      const completedResult: TaskResult = {
        taskId: 'task-concurrent-1',
        status: 'completed',
        result: 'Done',
      };

      const failedResult: TaskResult = {
        taskId: 'task-concurrent-2',
        status: 'failed',
        reason: 'Error occurred',
      };

      await expect(
        Promise.all([
          handler.handle(completedResult, { source: 'test-a' }),
          handler.handle(failedResult, { source: 'test-b' }),
        ]),
      ).resolves.toBeDefined();
    });
  });
}
