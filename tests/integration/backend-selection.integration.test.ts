import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AgentBackend, BackendProcessOptions, TaskMessage, TaskResult, ToolDefinition } from '../../src/types/index.js';

// Mock the Anthropic SDK (used by default ClaudeAgentBackend)
const sharedMockClaudeCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: sharedMockClaudeCreate },
  })),
}));

// Mock the openai module — all instances share the same create mock
const sharedMockOpenAiCreate = vi.fn();
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: sharedMockOpenAiCreate,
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
    // Simulate Claude calling mark_task_completed
    sharedMockClaudeCreate.mockResolvedValueOnce({
      content: [
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'mark_task_completed',
          input: { result: 'claude-result' },
        },
      ],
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
    expect(sharedMockClaudeCreate).toHaveBeenCalledOnce();
  });

  it('uses OpenAiAgentBackend when specified', async () => {
    const { OpenAiAgentBackend } = await import('../../src/backends/openai-agent-backend.js');

    // Simulate OpenAI calling mark_task_completed
    sharedMockOpenAiCreate.mockResolvedValueOnce({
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
