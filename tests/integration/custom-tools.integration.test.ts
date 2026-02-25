import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import type { ToolDefinition } from '../../src/types/index.js';
import { InMemoryQueueAdapter } from '../../src/testing/fakes/in-memory-queue-adapter.js';
import { RecordingResultHandler } from '../../src/testing/fakes/recording-result-handler.js';
import { AgentQueueConsumer } from '../../src/core/consumer.js';

vi.mock('../../src/core/task-processor.js', () => ({
  processTask: vi.fn(),
}));

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({}));

import { processTask } from '../../src/core/task-processor.js';

const mockProcessTask = processTask as ReturnType<typeof vi.fn>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Custom Tools Integration', () => {
  let adapter: InMemoryQueueAdapter;
  let resultHandler: RecordingResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new InMemoryQueueAdapter();
    resultHandler = new RecordingResultHandler();
  });

  it('passes custom tools to task processor', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-1',
        prompt: 'Calculate 2+2',
        correlationMetadata: {},
      }),
    );

    const calculatorTool: ToolDefinition = {
      name: 'calculator',
      description: 'Perform arithmetic',
      inputSchema: { expression: z.string() },
      handler: async (input) => ({
        content: [{ type: 'text' as const, text: String(eval(input.expression)) }],
      }),
    };

    mockProcessTask.mockImplementation(async (_task: any, options: any) => {
      // Verify custom tools are passed through
      expect(options.customTools).toHaveLength(1);
      expect(options.customTools[0].name).toBe('calculator');
      return { taskId: 'task-1', status: 'completed', result: 'done' };
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      tools: [calculatorTool],
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
  });

  it('supports multiple custom tools simultaneously', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-2',
        prompt: 'Use tools',
        correlationMetadata: {},
      }),
    );

    const tool1: ToolDefinition = {
      name: 'tool_a',
      description: 'First tool',
      inputSchema: { input: z.string() },
      handler: async () => ({ content: [{ type: 'text' as const, text: 'a' }] }),
    };

    const tool2: ToolDefinition = {
      name: 'tool_b',
      description: 'Second tool',
      inputSchema: { input: z.string() },
      handler: async () => ({ content: [{ type: 'text' as const, text: 'b' }] }),
    };

    mockProcessTask.mockImplementation(async (_task: any, options: any) => {
      expect(options.customTools).toHaveLength(2);
      const names = options.customTools.map((t: any) => t.name);
      expect(names).toContain('tool_a');
      expect(names).toContain('tool_b');
      return { taskId: 'task-2', status: 'completed', result: 'done' };
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      tools: [tool1, tool2],
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
  });

  it('consumer works without custom tools', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-3',
        prompt: 'No tools needed',
        correlationMetadata: {},
      }),
    );

    mockProcessTask.mockImplementation(async (_task: any, options: any) => {
      // No custom tools should be undefined or empty
      expect(options.customTools).toBeUndefined();
      return { taskId: 'task-3', status: 'completed', result: 'done' };
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
  });
});
