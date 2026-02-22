import { z } from 'zod';
import type { ToolDefinition, ToolResult, TaskResult } from '../types/index.js';

export function createMarkTaskFailedTool(
  taskId: string,
  onComplete: (result: TaskResult) => void,
): ToolDefinition {
  return {
    name: 'mark_task_failed',
    description:
      'Mark the current task as failed with a reason. Call this when you cannot complete the task.',
    inputSchema: { reason: z.string().describe('The reason why the task failed') },
    handler: async (input): Promise<ToolResult> => {
      onComplete({
        taskId,
        status: 'failed',
        reason: input.reason,
      });
      return { content: [{ type: 'text', text: 'Task marked as failed.' }] };
    },
  };
}
