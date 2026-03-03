import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TaskMessage } from '../../../src/types/index.js';

// Mock the Anthropic SDK (ClaudeAgentBackend uses messages.create)
const mockCreate = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}));

import { processTask } from '../../../src/core/task-processor.js';

/** Helper: build a messages.create response with tool_use blocks */
function toolUseResponse(toolCalls: Array<{ name: string; args: any }>) {
  return {
    content: toolCalls.map((tc, i) => ({
      type: 'tool_use',
      id: `toolu_${i}`,
      name: tc.name,
      input: tc.args,
    })),
  };
}

/** Helper: build a messages.create response with text only (no tool calls) */
function textResponse(text = 'Done') {
  return {
    content: [{ type: 'text', text }],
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
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask(baseTask);

    expect(mockCreate).toHaveBeenCalledOnce();
  });

  it('includes built-in tools in request', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask(baseTask);

    const callArgs = mockCreate.mock.calls[0][0];
    const toolNames = callArgs.tools.map((t: any) => t.name);
    expect(toolNames).toContain('mark_task_completed');
    expect(toolNames).toContain('mark_task_failed');
  });

  it('sends prompt to LLM', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask({ ...baseTask, prompt: 'Calculate 2+2' });

    const callArgs = mockCreate.mock.calls[0][0];
    const userMessage = callArgs.messages[0];
    expect(userMessage.content).toContain('Calculate 2+2');
  });

  it('sends system prompt to LLM', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask(
      { ...baseTask, systemPrompt: 'You are a calculator' },
      { systemPrompt: 'Default prompt' },
    );

    const callArgs = mockCreate.mock.calls[0][0];
    // Per-message systemPrompt overrides config-level
    expect(callArgs.system).toBe('You are a calculator');
  });

  it('uses config systemPrompt as fallback', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask(baseTask, { systemPrompt: 'Default prompt' });

    const callArgs = mockCreate.mock.calls[0][0];
    expect(callArgs.system).toBe('Default prompt');
  });

  it('handles mark_task_completed tool call and returns TaskResult', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: { answer: 42 } } }]),
    );

    const result = await processTask(baseTask);

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });
  });

  it('handles mark_task_failed tool call and returns TaskResult', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_failed', args: { reason: 'Cannot process' } }]),
    );

    const result = await processTask(baseTask);

    expect(result).toEqual({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Cannot process',
    });
  });

  it('returns failure if LLM never calls completion tool', async () => {
    mockCreate.mockResolvedValueOnce(textResponse());

    const result = await processTask(baseTask);

    expect(result.status).toBe('failed');
    expect(result.reason).toContain('without calling a completion tool');
  });

  it('does not include correlationMetadata in any LLM-visible data', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask({
      ...baseTask,
      correlationMetadata: { secret: 'routing-key', callbackUrl: 'http://internal' },
    });

    const callArgs = mockCreate.mock.calls[0][0];
    const messagesStr = JSON.stringify(callArgs.messages);
    expect(messagesStr).not.toContain('routing-key');
    expect(messagesStr).not.toContain('callbackUrl');
    expect(messagesStr).not.toContain('http://internal');

    const systemStr = JSON.stringify(callArgs.system ?? '');
    expect(systemStr).not.toContain('routing-key');
  });

  it('includes contextMetadata in prompt when present', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask({
      ...baseTask,
      contextMetadata: { key: 'value' },
    });

    const callArgs = mockCreate.mock.calls[0][0];
    const userMessage = callArgs.messages[0].content;
    expect(userMessage).toContain('key');
    expect(userMessage).toContain('value');
  });

  it('passes model option to SDK', async () => {
    mockCreate.mockResolvedValueOnce(
      toolUseResponse([{ name: 'mark_task_completed', args: { result: 'done' } }]),
    );

    await processTask(baseTask, { model: 'claude-sonnet-4-5-20250929' });

    const callArgs = mockCreate.mock.calls[0][0];
    expect(callArgs.model).toBe('claude-sonnet-4-5-20250929');
  });
});
