import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MessageHandler, QueueMessage, TaskMessage } from '../../src/types/index.js';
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

describe('Custom Message Handler Integration', () => {
  let adapter: InMemoryQueueAdapter;
  let resultHandler: RecordingResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new InMemoryQueueAdapter();
    resultHandler = new RecordingResultHandler();
  });

  it('uses custom message handler to transform messages', async () => {
    // Enqueue a message in a non-standard format (CSV)
    adapter.enqueue('task-custom|Do something special|{"key":"val"}');

    const customHandler: MessageHandler = {
      async parse(message: QueueMessage): Promise<TaskMessage> {
        const [taskId, prompt, metaJson] = message.body.split('|');
        return {
          taskId,
          prompt,
          correlationMetadata: JSON.parse(metaJson),
        };
      },
    };

    mockProcessTask.mockImplementation(async (task: any) => {
      expect(task.taskId).toBe('task-custom');
      expect(task.prompt).toBe('Do something special');
      expect(task.correlationMetadata).toEqual({ key: 'val' });
      return { taskId: task.taskId, status: 'completed', result: 'done' };
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      messageHandler: customHandler,
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].correlationMetadata).toEqual({ key: 'val' });
  });

  it('supports per-message system prompt override', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-prompt',
        prompt: 'Do task',
        correlationMetadata: {},
        systemPrompt: 'You are a specialized assistant for this task',
      }),
    );

    mockProcessTask.mockImplementation(async (task: any, _options: any) => {
      // Per-message systemPrompt should be on the task
      expect(task.systemPrompt).toBe('You are a specialized assistant for this task');
      return { taskId: task.taskId, status: 'completed', result: 'done' };
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      systemPrompt: 'Default system prompt',
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
  });

  it('falls back to default handler when no custom handler configured', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-default',
        prompt: 'Standard message',
        correlationMetadata: { source: 'test' },
      }),
    );

    mockProcessTask.mockResolvedValue({
      taskId: 'task-default',
      status: 'completed',
      result: 'done',
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      // No messageHandler — should use DefaultMessageHandler
    });

    const startPromise = consumer.start();
    await delay(50);
    await consumer.stop();
    await startPromise;
    consoleSpy.mockRestore();

    expect(mockProcessTask).toHaveBeenCalledOnce();
    const task = mockProcessTask.mock.calls[0][0];
    expect(task.taskId).toBe('task-default');
    expect(task.prompt).toBe('Standard message');
  });
});
