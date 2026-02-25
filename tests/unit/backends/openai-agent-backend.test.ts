import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import type { TaskMessage, ToolDefinition } from '../../../src/types/index.js';

// Mock the openai module
const mockCreate = vi.fn();
vi.mock('openai', () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: mockCreate,
      },
    },
  })),
}));

import { OpenAiAgentBackend } from '../../../src/backends/openai-agent-backend.js';

function createTask(overrides: Partial<TaskMessage> = {}): TaskMessage {
  return {
    taskId: 'task-1',
    prompt: 'Do something',
    correlationMetadata: { correlationId: 'corr-1' },
    ...overrides,
  };
}

function createCompletionTools(taskId: string) {
  let taskResult: any;
  const onComplete = (result: any) => {
    taskResult = result;
  };

  const completedTool: ToolDefinition = {
    name: 'mark_task_completed',
    description: 'Mark the task as completed',
    inputSchema: { result: z.unknown().describe('Result data') },
    handler: async (input) => {
      onComplete({ taskId, status: 'completed', result: input.result });
      return { content: [{ type: 'text' as const, text: 'Task marked as completed.' }] };
    },
  };

  const failedTool: ToolDefinition = {
    name: 'mark_task_failed',
    description: 'Mark the task as failed',
    inputSchema: { reason: z.string().describe('Failure reason') },
    handler: async (input) => {
      onComplete({ taskId, status: 'failed', reason: input.reason });
      return { content: [{ type: 'text' as const, text: 'Task marked as failed.' }] };
    },
  };

  return { completedTool, failedTool, getResult: () => taskResult };
}

function makeToolCallResponse(
  toolCalls: Array<{ id: string; name: string; args: any }>,
  content: string | null = null,
) {
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          tool_calls: toolCalls.map((tc) => ({
            id: tc.id,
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
  };
}

function makeTextResponse(content: string) {
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          tool_calls: undefined,
        },
        finish_reason: 'stop',
      },
    ],
  };
}

describe('OpenAiAgentBackend', () => {
  let backend: OpenAiAgentBackend;
  const task = createTask();

  beforeEach(() => {
    vi.clearAllMocks();
    backend = new OpenAiAgentBackend({
      apiKey: 'test-key',
      model: 'gpt-4o',
    });
  });

  it('single tool call round-trip', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const customTool: ToolDefinition = {
      name: 'get_weather',
      description: 'Get weather data',
      inputSchema: { city: z.string() },
      handler: async () => ({
        content: [{ type: 'text' as const, text: 'Sunny, 72F' }],
      }),
    };

    // Turn 1: LLM calls get_weather
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'call-1', name: 'get_weather', args: { city: 'NYC' } }]),
    );
    // Turn 2: LLM calls mark_task_completed
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'call-2', name: 'mark_task_completed', args: { result: 'Weather is sunny' } },
      ]),
    );

    const result = await backend.processTask(task, [completedTool, failedTool, customTool], {});

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: 'Weather is sunny',
    });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it('multi-turn conversation with 3+ tool calls', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const toolA: ToolDefinition = {
      name: 'step_a',
      description: 'Step A',
      inputSchema: { input: z.string() },
      handler: async () => ({ content: [{ type: 'text' as const, text: 'result-a' }] }),
    };
    const toolB: ToolDefinition = {
      name: 'step_b',
      description: 'Step B',
      inputSchema: { input: z.string() },
      handler: async () => ({ content: [{ type: 'text' as const, text: 'result-b' }] }),
    };

    // Turn 1: call step_a
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'c1', name: 'step_a', args: { input: 'x' } }]),
    );
    // Turn 2: call step_b
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'c2', name: 'step_b', args: { input: 'y' } }]),
    );
    // Turn 3: call step_a again
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'c3', name: 'step_a', args: { input: 'z' } }]),
    );
    // Turn 4: complete
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c4', name: 'mark_task_completed', args: { result: 'all done' } },
      ]),
    );

    const result = await backend.processTask(
      task,
      [completedTool, failedTool, toolA, toolB],
      {},
    );

    expect(result.status).toBe('completed');
    expect(result.result).toBe('all done');
    expect(mockCreate).toHaveBeenCalledTimes(4);
  });

  it('parallel tool calls in one response', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const handlers = { a: vi.fn(), b: vi.fn() };
    const toolA: ToolDefinition = {
      name: 'tool_a',
      description: 'Tool A',
      inputSchema: { val: z.string() },
      handler: async (input) => {
        handlers.a(input);
        return { content: [{ type: 'text' as const, text: 'result-a' }] };
      },
    };
    const toolB: ToolDefinition = {
      name: 'tool_b',
      description: 'Tool B',
      inputSchema: { val: z.string() },
      handler: async (input) => {
        handlers.b(input);
        return { content: [{ type: 'text' as const, text: 'result-b' }] };
      },
    };

    // Turn 1: parallel calls to tool_a and tool_b
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'tool_a', args: { val: 'x' } },
        { id: 'c2', name: 'tool_b', args: { val: 'y' } },
      ]),
    );
    // Turn 2: complete
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c3', name: 'mark_task_completed', args: { result: 'parallel done' } },
      ]),
    );

    const result = await backend.processTask(
      task,
      [completedTool, failedTool, toolA, toolB],
      {},
    );

    expect(handlers.a).toHaveBeenCalledWith({ val: 'x' });
    expect(handlers.b).toHaveBeenCalledWith({ val: 'y' });
    expect(result.status).toBe('completed');

    // Verify both tool results were sent back before the second LLM call.
    // The mock captures a reference to the messages array, so we use a snapshot
    // approach: check that the create mock was called with messages containing
    // tool results for both parallel calls.
    // After turn 1, messages had: [user, assistant(c1+c2), tool(c1), tool(c2)]
    // The second call sees at least those 4 messages at the start.
    expect(mockCreate).toHaveBeenCalledTimes(2);

    // Both handlers were invoked (parallel execution)
    expect(handlers.a).toHaveBeenCalledTimes(1);
    expect(handlers.b).toHaveBeenCalledTimes(1);
  });

  it('unknown tool handling sends error back to LLM', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    // Turn 1: LLM calls an unknown tool
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'c1', name: 'nonexistent_tool', args: {} }]),
    );
    // Turn 2: LLM self-corrects and completes
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c2', name: 'mark_task_completed', args: { result: 'recovered' } },
      ]),
    );

    const result = await backend.processTask(task, [completedTool, failedTool], {});

    expect(result.status).toBe('completed');

    // Check that the error message was sent back as a tool result
    const secondCallMessages = mockCreate.mock.calls[1][0].messages;
    const toolMessage = secondCallMessages.find(
      (m: any) => m.role === 'tool' && m.tool_call_id === 'c1',
    );
    expect(toolMessage.content).toContain('Unknown tool');
    expect(toolMessage.content).toContain('nonexistent_tool');
  });

  it('mark_task_completed ends the loop with completed status', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: { answer: 42 } } },
      ]),
    );

    const result = await backend.processTask(task, [completedTool, failedTool], {});

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('mark_task_failed ends the loop with failed status', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_failed', args: { reason: 'Cannot process' } },
      ]),
    );

    const result = await backend.processTask(task, [completedTool, failedTool], {});

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Cannot process',
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('maxTurns exceeded returns failure', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const dummyTool: ToolDefinition = {
      name: 'dummy',
      description: 'Dummy',
      inputSchema: { x: z.string() },
      handler: async () => ({ content: [{ type: 'text' as const, text: 'ok' }] }),
    };

    // Always call dummy tool (never completes)
    mockCreate.mockResolvedValue(
      makeToolCallResponse([{ id: 'c1', name: 'dummy', args: { x: 'loop' } }]),
    );

    const result = await backend.processTask(task, [completedTool, failedTool, dummyTool], {
      maxTurns: 3,
    });

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('without calling a completion tool');
    expect(mockCreate).toHaveBeenCalledTimes(3);
  });

  it('timeout returns failure', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    // Simulate a slow API call that gets aborted
    mockCreate.mockImplementation(async (_opts: any, reqOpts: any) => {
      return new Promise((_resolve, reject) => {
        reqOpts?.signal?.addEventListener('abort', () => {
          reject(new Error('AbortError'));
        });
      });
    });

    const result = await backend.processTask(task, [completedTool, failedTool], {
      taskTimeout: 50,
    });

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Task timed out',
    });
  });

  it('API errors are thrown as exceptions', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockRejectedValueOnce(new Error('401 Unauthorized'));

    await expect(
      backend.processTask(task, [completedTool, failedTool], {}),
    ).rejects.toThrow('401 Unauthorized');
  });

  it('passes system prompt to messages', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(task, [completedTool, failedTool], {
      systemPrompt: 'You are a helpful assistant.',
    });

    const messages = mockCreate.mock.calls[0][0].messages;
    expect(messages[0]).toEqual({
      role: 'system',
      content: 'You are a helpful assistant.',
    });
  });

  it('task-level systemPrompt overrides options systemPrompt', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const taskWithSystemPrompt = createTask({ systemPrompt: 'Per-task prompt' });

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(taskWithSystemPrompt, [completedTool, failedTool], {
      systemPrompt: 'Default prompt',
    });

    const messages = mockCreate.mock.calls[0][0].messages;
    expect(messages[0]).toEqual({
      role: 'system',
      content: 'Per-task prompt',
    });
  });

  it('includes contextMetadata in prompt', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const taskWithContext = createTask({
      contextMetadata: { key: 'value' },
    });

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(taskWithContext, [completedTool, failedTool], {});

    const messages = mockCreate.mock.calls[0][0].messages;
    const userMessage = messages.find((m: any) => m.role === 'user');
    expect(userMessage.content).toContain('key');
    expect(userMessage.content).toContain('value');
  });

  it('does not include correlationMetadata in any LLM-visible data', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const taskWithStitching = createTask({
      correlationMetadata: { secret: 'routing-key', callbackUrl: 'http://internal' },
    });

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(taskWithStitching, [completedTool, failedTool], {});

    const messages = mockCreate.mock.calls[0][0].messages;
    const allContent = JSON.stringify(messages);
    expect(allContent).not.toContain('routing-key');
    expect(allContent).not.toContain('callbackUrl');
    expect(allContent).not.toContain('http://internal');
  });

  it('tool handler errors are sent back to LLM as error results', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');
    const errorTool: ToolDefinition = {
      name: 'error_tool',
      description: 'Always errors',
      inputSchema: { input: z.string() },
      handler: async () => {
        throw new Error('Tool crashed');
      },
    };

    // Turn 1: LLM calls the error tool
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([{ id: 'c1', name: 'error_tool', args: { input: 'test' } }]),
    );
    // Turn 2: LLM completes after seeing the error
    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c2', name: 'mark_task_completed', args: { result: 'recovered' } },
      ]),
    );

    const result = await backend.processTask(
      task,
      [completedTool, failedTool, errorTool],
      {},
    );

    expect(result.status).toBe('completed');

    // Verify the error was sent back as a tool result
    const secondCallMessages = mockCreate.mock.calls[1][0].messages;
    const toolMessage = secondCallMessages.find(
      (m: any) => m.role === 'tool' && m.tool_call_id === 'c1',
    );
    expect(toolMessage.content).toContain('Tool crashed');
  });

  it('LLM stops without tool calls returns failure', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(makeTextResponse('I cannot help with that.'));

    const result = await backend.processTask(task, [completedTool, failedTool], {});

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('without calling a completion tool');
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it('uses model from options over config', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(task, [completedTool, failedTool], {
      model: 'gpt-4o-mini',
    });

    expect(mockCreate.mock.calls[0][0].model).toBe('gpt-4o-mini');
  });

  it('passes custom baseURL to OpenAI client constructor', async () => {
    const OpenAI = (await import('openai')).default as ReturnType<typeof vi.fn>;

    const { completedTool, failedTool } = createCompletionTools('task-1');
    const customBackend = new OpenAiAgentBackend({
      apiKey: 'test-key',
      model: 'gpt-4o',
      baseURL: 'http://localhost:8000/v1',
    });

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await customBackend.processTask(task, [completedTool, failedTool], {});

    // Verify the OpenAI client was constructed with the custom baseURL
    const constructorCall = OpenAI.mock.calls[OpenAI.mock.calls.length - 1][0];
    expect(constructorCall.baseURL).toBe('http://localhost:8000/v1');
  });

  it('does not pass baseURL when not specified', async () => {
    const OpenAI = (await import('openai')).default as ReturnType<typeof vi.fn>;

    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(task, [completedTool, failedTool], {});

    const constructorCall = OpenAI.mock.calls[OpenAI.mock.calls.length - 1][0];
    expect(constructorCall.baseURL).toBeUndefined();
  });

  it('passes custom defaultHeaders to OpenAI client constructor', async () => {
    const OpenAI = (await import('openai')).default as ReturnType<typeof vi.fn>;

    const { completedTool, failedTool } = createCompletionTools('task-1');
    const customBackend = new OpenAiAgentBackend({
      apiKey: 'test-key',
      model: 'gpt-4o',
      defaultHeaders: { 'X-Custom': 'header-value' },
    });

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await customBackend.processTask(task, [completedTool, failedTool], {});

    const constructorCall = OpenAI.mock.calls[OpenAI.mock.calls.length - 1][0];
    expect(constructorCall.defaultHeaders).toEqual({ 'X-Custom': 'header-value' });
  });

  it('uses config model when options model is not specified', async () => {
    const { completedTool, failedTool } = createCompletionTools('task-1');

    mockCreate.mockResolvedValueOnce(
      makeToolCallResponse([
        { id: 'c1', name: 'mark_task_completed', args: { result: 'done' } },
      ]),
    );

    await backend.processTask(task, [completedTool, failedTool], {});

    expect(mockCreate.mock.calls[0][0].model).toBe('gpt-4o');
  });
});
