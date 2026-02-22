import { z } from 'zod';
import type { ToolDefinition, ToolResult, TaskResult } from '../types/index.js';

export function createMarkTaskCompletedTool(
  taskId: string,
  onComplete: (result: TaskResult) => void,
): ToolDefinition {
  return {
    name: 'mark_task_completed',
    description:
      'Mark the current task as completed with a result payload. Call this when you have finished processing the task successfully.',
    inputSchema: { result: z.unknown().describe('The result data for the completed task') },
    handler: async (input): Promise<ToolResult> => {
      onComplete({
        taskId,
        status: 'completed',
        result: input.result,
      });
      return { content: [{ type: 'text', text: 'Task marked as completed.' }] };
    },
  };
}
