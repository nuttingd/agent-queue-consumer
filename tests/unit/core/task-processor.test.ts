import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TaskMessage } from '../../../src/types/index.js';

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

import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { processTask } from '../../../src/core/task-processor.js';

const mockQuery = query as ReturnType<typeof vi.fn>;
const _mockTool = tool as unknown as ReturnType<typeof vi.fn>;
const mockCreateSdkMcpServer = createSdkMcpServer as ReturnType<typeof vi.fn>;

function createMockQuery(messages: any[] = []) {
  async function* generator() {
    for (const msg of messages) {
      yield msg;
    }
  }
  return generator();
}

// Create a mock query that simulates the LLM calling a tool handler
function createToolCallingQuery(toolName: string, toolArgs: any) {
  return {
    async *[Symbol.asyncIterator]() {
      // Find the registered tool and call its handler
      const lastCall =
        mockCreateSdkMcpServer.mock.calls[mockCreateSdkMcpServer.mock.calls.length - 1];
      const tools = lastCall[0].tools;
      const targetTool = tools.find((t: any) => t.name === toolName);
      if (targetTool) {
        await targetTool.handler(toolArgs, {});
      }
      yield { type: 'assistant', message: {} };
    },
  };
}

describe('processTask', () => {
  const baseTask: TaskMessage = {
    taskId: 'task-1',
    prompt: 'Do something',
    correlationMetadata: { correlationId: 'corr-1' },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates isolated LLM conversation per task', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask(baseTask);

    expect(mockQuery).toHaveBeenCalledOnce();
    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.options.persistSession).toBe(false);
  });

  it('includes built-in tools in MCP server', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask(baseTask);

    expect(mockCreateSdkMcpServer).toHaveBeenCalledOnce();
    const serverOpts = mockCreateSdkMcpServer.mock.calls[0][0];
    const toolNames = serverOpts.tools.map((t: any) => t.name);
    expect(toolNames).toContain('mark_task_completed');
    expect(toolNames).toContain('mark_task_failed');
  });

  it('sends prompt to LLM', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask({ ...baseTask, prompt: 'Calculate 2+2' });

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.prompt).toContain('Calculate 2+2');
  });

  it('sends system prompt to LLM', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask(
      { ...baseTask, systemPrompt: 'You are a calculator' },
      { systemPrompt: 'Default prompt' },
    );

    const callArgs = mockQuery.mock.calls[0][0];
    // Per-message systemPrompt overrides config-level
    expect(callArgs.options.systemPrompt).toBe('You are a calculator');
  });

  it('uses config systemPrompt as fallback', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask(baseTask, { systemPrompt: 'Default prompt' });

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.options.systemPrompt).toBe('Default prompt');
  });

  it('handles mark_task_completed tool call and returns TaskResult', async () => {
    mockQuery.mockReturnValue(
      createToolCallingQuery('mark_task_completed', { result: { answer: 42 } }),
    );

    const result = await processTask(baseTask);

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });
  });

  it('handles mark_task_failed tool call and returns TaskResult', async () => {
    mockQuery.mockReturnValue(
      createToolCallingQuery('mark_task_failed', { reason: 'Cannot process' }),
    );

    const result = await processTask(baseTask);

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Cannot process',
    });
  });

  it('returns failure if LLM never calls completion tool', async () => {
    mockQuery.mockReturnValue(createMockQuery([{ type: 'result', subtype: 'success' }]));

    const result = await processTask(baseTask);

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('without calling a completion tool');
  });

  it('does not include correlationMetadata in any LLM-visible data', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask({
      ...baseTask,
      correlationMetadata: { secret: 'routing-key', callbackUrl: 'http://internal' },
    });

    const callArgs = mockQuery.mock.calls[0][0];
    const promptStr = JSON.stringify(callArgs.prompt);
    expect(promptStr).not.toContain('routing-key');
    expect(promptStr).not.toContain('callbackUrl');
    expect(promptStr).not.toContain('http://internal');

    const optionsStr = JSON.stringify(callArgs.options.systemPrompt ?? '');
    expect(optionsStr).not.toContain('routing-key');
  });

  it('includes contextMetadata in prompt when present', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask({
      ...baseTask,
      contextMetadata: { key: 'value' },
    });

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.prompt).toContain('key');
    expect(callArgs.prompt).toContain('value');
  });

  it('passes model option to SDK', async () => {
    mockQuery.mockReturnValue(createToolCallingQuery('mark_task_completed', { result: 'done' }));

    await processTask(baseTask, { model: 'claude-sonnet-4-5-20250929' });

    const callArgs = mockQuery.mock.calls[0][0];
    expect(callArgs.options.model).toBe('claude-sonnet-4-5-20250929');
  });
});
