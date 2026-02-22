import { describe, it, expect, vi } from 'vitest';
import { createMarkTaskFailedTool } from '../../../src/tools/mark-task-failed.js';

describe('createMarkTaskFailedTool', () => {
  it('returns a ToolDefinition with correct name', () => {
    const tool = createMarkTaskFailedTool('task-1', vi.fn());
    expect(tool.name).toBe('mark_task_failed');
  });

  it('returns a ToolDefinition with description', () => {
    const tool = createMarkTaskFailedTool('task-1', vi.fn());
    expect(tool.description).toBeTruthy();
  });

  it('handler calls onComplete with failed status and reason', async () => {
    const onComplete = vi.fn();
    const tool = createMarkTaskFailedTool('task-1', onComplete);

    await tool.handler({ reason: 'Could not parse input' });

    expect(onComplete).toHaveBeenCalledWith({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Could not parse input',
    });
  });

  it('handler returns success ToolResult', async () => {
    const tool = createMarkTaskFailedTool('task-1', vi.fn());
    const result = await tool.handler({ reason: 'error' });

    expect(result.content).toEqual([{ type: 'text', text: 'Task marked as failed.' }]);
    expect(result.isError).toBeUndefined();
  });
});
