import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import type { ToolDefinition } from '../../../src/types/index.js';

// Mock the SDK
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  tool: vi.fn((name: string, description: string, inputSchema: any, handler: any) => ({
    name,
    description,
    inputSchema,
    handler,
  })),
  createSdkMcpServer: vi.fn((options: any) => ({
    type: 'sdk',
    name: options.name,
    instance: {},
  })),
  query: vi.fn(),
}));

import { query, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { processTask } from '../../../src/core/task-processor.js';

const mockQuery = query as ReturnType<typeof vi.fn>;
const mockCreateSdkMcpServer = createSdkMcpServer as ReturnType<typeof vi.fn>;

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

    // Set up mock query that calls the failing tool then completes
    mockQuery.mockReturnValue({
      async *[Symbol.asyncIterator]() {
        const lastCall =
          mockCreateSdkMcpServer.mock.calls[mockCreateSdkMcpServer.mock.calls.length - 1];
        const tools = lastCall[0].tools;

        // Call the failing custom tool
        const failTool = tools.find((t: any) => t.name === 'failing_tool');
        if (failTool) {
          const result = await failTool.handler({ input: 'test' }, {});
          // Verify the error was caught and wrapped
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toBe('Tool exploded');
        }

        // Then call mark_task_completed to end the conversation
        const completeTool = tools.find((t: any) => t.name === 'mark_task_completed');
        if (completeTool) {
          await completeTool.handler({ result: 'recovered' }, {});
        }

        yield { type: 'assistant', message: {} };
      },
    });

    const result = await processTask(
      { taskId: 'task-1', prompt: 'test', correlationMetadata: {} },
      { customTools: [failingTool] },
    );

    expect(result.status).toBe('completed');
    expect(result.result).toBe('recovered');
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

    mockQuery.mockReturnValue({
      async *[Symbol.asyncIterator]() {
        const lastCall =
          mockCreateSdkMcpServer.mock.calls[mockCreateSdkMcpServer.mock.calls.length - 1];
        const tools = lastCall[0].tools;

        const foundTool = tools.find((t: any) => t.name === 'good_tool');
        if (foundTool) {
          const result = await foundTool.handler({ input: 'hello' }, {});
          expect(result.isError).toBeUndefined();
          expect(result.content[0].text).toBe('Result: hello');
        }

        const completeTool = tools.find((t: any) => t.name === 'mark_task_completed');
        if (completeTool) {
          await completeTool.handler({ result: 'done' }, {});
        }

        yield { type: 'assistant', message: {} };
      },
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

    mockQuery.mockReturnValue({
      async *[Symbol.asyncIterator]() {
        const lastCall =
          mockCreateSdkMcpServer.mock.calls[mockCreateSdkMcpServer.mock.calls.length - 1];
        const tools = lastCall[0].tools;

        const foundTool = tools.find((t: any) => t.name === 'string_throw_tool');
        if (foundTool) {
          const result = await foundTool.handler({ input: 'test' }, {});
          expect(result.isError).toBe(true);
          expect(result.content[0].text).toBe('raw string error');
        }

        const completeTool = tools.find((t: any) => t.name === 'mark_task_completed');
        if (completeTool) {
          await completeTool.handler({ result: 'recovered' }, {});
        }

        yield { type: 'assistant', message: {} };
      },
    });

    const result = await processTask(
      { taskId: 'task-1', prompt: 'test', correlationMetadata: {} },
      { customTools: [stringThrowTool] },
    );

    expect(result.status).toBe('completed');
  });
});
