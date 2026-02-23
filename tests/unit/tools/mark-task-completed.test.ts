import { describe, it, expect, vi } from 'vitest';
import { createMarkTaskCompletedTool } from '../../../src/tools/mark-task-completed.js';

describe('createMarkTaskCompletedTool', () => {
  it('returns a ToolDefinition with correct name', () => {
    const tool = createMarkTaskCompletedTool('task-1', vi.fn());
    expect(tool.name).toBe('mark_task_completed');
  });

  it('returns a ToolDefinition with description', () => {
    const tool = createMarkTaskCompletedTool('task-1', vi.fn());
    expect(tool.description).toBeTruthy();
  });

  it('handler calls onComplete with completed status and payload', async () => {
    const onComplete = vi.fn();
    const tool = createMarkTaskCompletedTool('task-1', onComplete);

    await tool.handler({ result: { answer: 42 } });

    expect(onComplete).toHaveBeenCalledWith({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });
  });

  it('handler returns success ToolResult', async () => {
    const tool = createMarkTaskCompletedTool('task-1', vi.fn());
    const result = await tool.handler({ result: 'done' });

    expect(result.content).toEqual([{ type: 'text', text: 'Task marked as completed.' }]);
    expect(result.isError).toBeUndefined();
  });

  it('handler handles undefined result payload', async () => {
    const onComplete = vi.fn();
    const tool = createMarkTaskCompletedTool('task-1', onComplete);

    await tool.handler({ result: undefined });

    expect(onComplete).toHaveBeenCalledWith({
      taskId: 'task-1',
      status: 'completed',
      result: undefined,
    });
  });
});
