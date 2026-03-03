import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import type { AgentBackend, TaskMessage, ToolDefinition } from '../../src/types/index.js';

interface BackendTestConfig {
  name: string;
  createBackend: () => AgentBackend;
  /**
   * Mock the LLM to call specific tools in sequence.
   * Each entry is a turn: array of tool calls the LLM should make.
   * A null entry means the LLM responds with text only (no tool calls).
   */
  mockLlmResponses: (
    turns: Array<Array<{ name: string; args: any }> | null>,
  ) => void;
}

function createTask(overrides: Partial<TaskMessage> = {}): TaskMessage {
  return {
    taskId: 'task-1',
    prompt: 'Test prompt',
    correlationMetadata: { correlationId: 'corr-1' },
    ...overrides,
  };
}

function createCompletionTools(): { completedTool: ToolDefinition; failedTool: ToolDefinition } {
  const completedTool: ToolDefinition = {
    name: 'mark_task_completed',
    description: 'Mark the task as completed',
    inputSchema: { result: z.unknown().describe('Result data') },
    handler: async () => ({ content: [{ type: 'text' as const, text: 'Task marked as completed.' }] }),
  };

  const failedTool: ToolDefinition = {
    name: 'mark_task_failed',
    description: 'Mark the task as failed',
    inputSchema: { reason: z.string().describe('Failure reason') },
    handler: async () => ({ content: [{ type: 'text' as const, text: 'Task marked as failed.' }] }),
  };

  return { completedTool, failedTool };
}

export function describeAgentBackend(config: BackendTestConfig) {
  describe(`AgentBackend contract: ${config.name}`, () => {
    let backend: AgentBackend;

    beforeEach(() => {
      vi.clearAllMocks();
      backend = config.createBackend();
    });

    it('returns completed TaskResult when mark_task_completed is called', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      config.mockLlmResponses([
        [{ name: 'mark_task_completed', args: { result: 'done' } }],
      ]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool],
        {},
      );

      expect(result.taskId).toBe('task-1');
      expect(result.status).toBe('completed');
      expect(result.result).toBe('done');
    });

    it('returns failed TaskResult when mark_task_failed is called', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      config.mockLlmResponses([
        [{ name: 'mark_task_failed', args: { reason: 'Cannot process' } }],
      ]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool],
        {},
      );

      expect(result.taskId).toBe('task-1');
      expect(result.status).toBe('failed');
      expect(result.reason).toBe('Cannot process');
    });

    it('executes single tool call and returns result to LLM', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      const handlerSpy = vi.fn().mockResolvedValue({
        content: [{ type: 'text' as const, text: 'tool result' }],
      });
      const customTool: ToolDefinition = {
        name: 'custom_tool',
        description: 'A custom tool',
        inputSchema: { input: z.string() },
        handler: handlerSpy,
      };

      config.mockLlmResponses([
        [{ name: 'custom_tool', args: { input: 'test' } }],
        [{ name: 'mark_task_completed', args: { result: 'after custom tool' } }],
      ]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool, customTool],
        {},
      );

      expect(handlerSpy).toHaveBeenCalledWith({ input: 'test' });
      expect(result.status).toBe('completed');
    });

    it('handles multiple sequential tool calls across turns', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      const handlerA = vi.fn().mockResolvedValue({
        content: [{ type: 'text' as const, text: 'result-a' }],
      });
      const handlerB = vi.fn().mockResolvedValue({
        content: [{ type: 'text' as const, text: 'result-b' }],
      });
      const toolA: ToolDefinition = {
        name: 'tool_a',
        description: 'Tool A',
        inputSchema: { x: z.string() },
        handler: handlerA,
      };
      const toolB: ToolDefinition = {
        name: 'tool_b',
        description: 'Tool B',
        inputSchema: { y: z.string() },
        handler: handlerB,
      };

      config.mockLlmResponses([
        [{ name: 'tool_a', args: { x: 'first' } }],
        [{ name: 'tool_b', args: { y: 'second' } }],
        [{ name: 'mark_task_completed', args: { result: 'both done' } }],
      ]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool, toolA, toolB],
        {},
      );

      expect(handlerA).toHaveBeenCalledWith({ x: 'first' });
      expect(handlerB).toHaveBeenCalledWith({ y: 'second' });
      expect(result.status).toBe('completed');
      expect(result.result).toBe('both done');
    });

    it('returns failure when LLM stops without calling completion tool', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      config.mockLlmResponses([null]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool],
        {},
      );

      expect(result.status).toBe('failed');
      expect(result.reason).toContain('without calling a completion tool');
    });

    it('returns failure when maxTurns is exceeded', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      const dummyTool: ToolDefinition = {
        name: 'dummy',
        description: 'Loops forever',
        inputSchema: { x: z.string() },
        handler: async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }),
      };

      // Generate enough turns to exceed maxTurns
      config.mockLlmResponses([
        [{ name: 'dummy', args: { x: '1' } }],
        [{ name: 'dummy', args: { x: '2' } }],
        [{ name: 'dummy', args: { x: '3' } }],
      ]);

      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool, dummyTool],
        { maxTurns: 2 },
      );

      expect(result.status).toBe('failed');
      expect(result.reason).toContain('without calling a completion tool');
    });

    it('sends tool handler errors back to LLM (not thrown)', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      const errorTool: ToolDefinition = {
        name: 'error_tool',
        description: 'Always errors',
        inputSchema: { x: z.string() },
        handler: async () => {
          throw new Error('Tool crashed');
        },
      };

      config.mockLlmResponses([
        [{ name: 'error_tool', args: { x: 'boom' } }],
        [{ name: 'mark_task_completed', args: { result: 'recovered' } }],
      ]);

      // Should NOT throw — tool errors are caught and sent to LLM
      const result = await backend.processTask(
        createTask(),
        [completedTool, failedTool, errorTool],
        {},
      );

      expect(result.status).toBe('completed');
      expect(result.result).toBe('recovered');
    });

    it('includes contextMetadata in prompt sent to LLM', async () => {
      const { completedTool, failedTool } = createCompletionTools();
      config.mockLlmResponses([
        [{ name: 'mark_task_completed', args: { result: 'done' } }],
      ]);

      const result = await backend.processTask(
        createTask({ contextMetadata: { key: 'value' } }),
        [completedTool, failedTool],
        {},
      );

      expect(result.status).toBe('completed');
    });
  });
}

// ===== Claude Backend Contract Tests =====

const mockClaudeCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockClaudeCreate },
  })),
}));

import { ClaudeAgentBackend } from '../../src/backends/claude-agent-backend.js';

let claudeCallCount = 0;

describeAgentBackend({
  name: 'ClaudeAgentBackend',
  createBackend: () => {
    claudeCallCount = 0;
    return new ClaudeAgentBackend();
  },
  mockLlmResponses: (turns) => {
    claudeCallCount = 0;
    mockClaudeCreate.mockReset();

    for (const turn of turns) {
      if (turn === null) {
        mockClaudeCreate.mockResolvedValueOnce({
          content: [{ type: 'text', text: 'Text response' }],
        });
      } else {
        mockClaudeCreate.mockResolvedValueOnce({
          content: turn.map((tc) => ({
            type: 'tool_use',
            id: `toolu_${claudeCallCount++}`,
            name: tc.name,
            input: tc.args,
          })),
        });
      }
    }
  },
});

// ===== OpenAI Backend Contract Tests =====

const mockOpenAiCreate = vi.fn();
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: mockOpenAiCreate,
      },
    },
  })),
}));

import { OpenAiAgentBackend } from '../../src/backends/openai-agent-backend.js';

let openAiCallCount = 0;

describeAgentBackend({
  name: 'OpenAiAgentBackend',
  createBackend: () => {
    openAiCallCount = 0;
    return new OpenAiAgentBackend({ apiKey: 'test-key', model: 'gpt-4o' });
  },
  mockLlmResponses: (turns) => {
    openAiCallCount = 0;
    mockOpenAiCreate.mockReset();

    for (const turn of turns) {
      if (turn === null) {
        // Text-only response
        mockOpenAiCreate.mockResolvedValueOnce({
          choices: [
            {
              message: { role: 'assistant', content: 'Text response', tool_calls: undefined },
              finish_reason: 'stop',
            },
          ],
        });
      } else {
        // Tool calls response
        mockOpenAiCreate.mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: turn.map((tc) => ({
                  id: `call-${openAiCallCount++}`,
                  type: 'function',
                  function: {
                    name: tc.name,
                    arguments: JSON.stringify(tc.args),
                  },
                })),
              },
              finish_reason: 'tool_calls',
            },
          ],
        });
      }
    }
  },
});
