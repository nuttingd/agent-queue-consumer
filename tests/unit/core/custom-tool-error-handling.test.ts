import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import type { ToolDefinition } from '../../../src/types/index.js';

// Mock the Anthropic SDK
const mockCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}));

import { processTask } from '../../../src/core/task-processor.js';

describe('Custom tool error handling in TaskProcessor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('wraps custom tool handler errors as isError tool results', async () => {
    const failingTool: ToolDefinition = {
      name: 'failing_tool',
      description: 'A tool that throws',
      inputSchema: { input: z.string() },
      handler: async () => {
        throw new Error('Tool exploded');
      },
    };

    // Turn 1: call failing_tool — backend catches the error and sends it back
    // Turn 2: call mark_task_completed to finish
    mockCreate
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'failing_tool', input: { input: 'test' } },
        ],
      })
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_2', name: 'mark_task_completed', input: { result: 'recovered' } },
        ],
      });

    const result = await processTask(
      { taskId: 'task-1', prompt: 'test', correlationMetadata: {} },
      { customTools: [failingTool] },
    );

    expect(result.status).toBe('completed');
    expect(result.result).toBe('recovered');

    // Verify the error was sent back to the LLM as a tool_result
    const secondCall = mockCreate.mock.calls[1][0];
    const toolResultMsg = secondCall.messages.find(
      (m: any) => m.role === 'user' && Array.isArray(m.content) && m.content.some((c: any) => c.is_error),
    );
    expect(toolResultMsg).toBeDefined();
  });

  it('passes successful custom tool results through', async () => {
    const goodTool: ToolDefinition = {
      name: 'good_tool',
      description: 'A tool that works',
      inputSchema: { input: z.string() },
      handler: async (args) => ({
        content: [{ type: 'text' as const, text: `Result: ${args.input}` }],
      }),
    };

    mockCreate
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'good_tool', input: { input: 'hello' } },
        ],
      })
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_2', name: 'mark_task_completed', input: { result: 'done' } },
        ],
      });

    const result = await processTask(
      { taskId: 'task-1', prompt: 'test', correlationMetadata: {} },
      { customTools: [goodTool] },
    );

    expect(result.status).toBe('completed');
  });

  it('wraps non-Error thrown values as string', async () => {
    const stringThrowTool: ToolDefinition = {
      name: 'string_throw_tool',
      description: 'A tool that throws a string',
      inputSchema: { input: z.string() },
      handler: async () => {
        throw 'raw string error';
      },
    };

    mockCreate
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'string_throw_tool', input: { input: 'test' } },
        ],
      })
      .mockResolvedValueOnce({
        content: [
          { type: 'tool_use', id: 'toolu_2', name: 'mark_task_completed', input: { result: 'recovered' } },
        ],
      });

    const result = await processTask(
      { taskId: 'task-1', prompt: 'test', correlationMetadata: {} },
      { customTools: [stringThrowTool] },
    );

    expect(result.status).toBe('completed');

    // Verify the string error was sent back
    const secondCall = mockCreate.mock.calls[1][0];
    const toolResultMsg = secondCall.messages.find(
      (m: any) => m.role === 'user' && Array.isArray(m.content) && m.content.some((c: any) => c.is_error),
    );
    expect(toolResultMsg).toBeDefined();
    const errorResult = toolResultMsg.content.find((c: any) => c.is_error);
    expect(errorResult.content).toContain('raw string error');
  });
});
