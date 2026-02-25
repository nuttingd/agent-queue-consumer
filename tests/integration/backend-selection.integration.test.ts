import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AgentBackend, BackendProcessOptions, TaskMessage, TaskResult, ToolDefinition } from '../../src/types/index.js';

// Mock the Claude SDK to avoid needing a real Claude Code installation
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

// Mock the openai module — all instances share the same create mock
const sharedMockCreate = vi.fn();
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: sharedMockCreate,
      },
    },
  })),
}));

import { processTask } from '../../src/core/task-processor.js';

describe('Backend Selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults to ClaudeAgentBackend when no agentBackend is specified', async () => {
    // The Claude SDK query is mocked, so we verify it gets called
    const { query, createSdkMcpServer } = await import('@anthropic-ai/claude-agent-sdk');
    const mockQuery = query as ReturnType<typeof vi.fn>;
    const mockCreateSdkMcpServer = createSdkMcpServer as ReturnType<typeof vi.fn>;

    // Simulate Claude calling mark_task_completed
    mockQuery.mockReturnValue({
      async *[Symbol.asyncIterator]() {
        const lastCall =
          mockCreateSdkMcpServer.mock.calls[mockCreateSdkMcpServer.mock.calls.length - 1];
        const tools = lastCall[0].tools;
        const completedTool = tools.find((t: any) => t.name === 'mark_task_completed');
        if (completedTool) {
          await completedTool.handler({ result: 'claude-result' }, {});
        }
        yield { type: 'assistant', message: {} };
      },
    });

    const result = await processTask(
      {
        taskId: 'test-1',
        prompt: 'Test task',
        correlationMetadata: {},
      },
      {
        // No agentBackend — should default to Claude
        systemPrompt: 'Test',
      },
    );

    expect(result.status).toBe('completed');
    expect(result.result).toBe('claude-result');
    expect(mockQuery).toHaveBeenCalledOnce();
  });

  it('uses OpenAiAgentBackend when specified', async () => {
    const { OpenAiAgentBackend } = await import('../../src/backends/openai-agent-backend.js');

    // Simulate OpenAI calling mark_task_completed
    sharedMockCreate.mockResolvedValueOnce({
      choices: [
        {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call-1',
                type: 'function',
                function: {
                  name: 'mark_task_completed',
                  arguments: JSON.stringify({ result: 'openai-result' }),
                },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    });

    const backend = new OpenAiAgentBackend({
      apiKey: 'test-key',
      model: 'gpt-4o',
    });

    const result = await processTask(
      {
        taskId: 'test-2',
        prompt: 'Test task',
        correlationMetadata: {},
      },
      {
        agentBackend: backend,
        systemPrompt: 'Test',
      },
    );

    expect(result.status).toBe('completed');
    expect(result.result).toBe('openai-result');
  });

  it('uses a custom AgentBackend implementation when specified', async () => {
    // Create a custom backend that immediately completes
    const customBackend: AgentBackend = {
      processTask: async (
        task: TaskMessage,
        _tools: ToolDefinition[],
        _options: BackendProcessOptions,
      ): Promise<TaskResult> => {
        return {
          taskId: task.taskId,
          status: 'completed',
          result: 'custom-backend-result',
        };
      },
    };

    const result = await processTask(
      {
        taskId: 'test-3',
        prompt: 'Test task',
        correlationMetadata: {},
      },
      {
        agentBackend: customBackend,
      },
    );

    expect(result).toEqual({
      taskId: 'test-3',
      status: 'completed',
      result: 'custom-backend-result',
    });
  });
});
