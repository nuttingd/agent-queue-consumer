import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type {
  QueueAdapter,
  QueueMessage,
  TaskMessage,
  TaskResult,
  ResultHandler,
} from '../../../src/types/index.js';

// Mock processTask
vi.mock('../../../src/core/task-processor.js', () => ({
  processTask: vi.fn(),
}));

import { processTask } from '../../../src/core/task-processor.js';
import { AgentQueueConsumer } from '../../../src/core/consumer.js';

const mockProcessTask = processTask as ReturnType<typeof vi.fn>;

function createMockAdapter(
  messages: QueueMessage[] = [],
): QueueAdapter & { _messages: QueueMessage[] } {
  const _messages = [...messages];
  let delivered = false;
  return {
    _messages,
    receive: vi.fn(async (max: number) => {
      if (!delivered && _messages.length > 0) {
        delivered = true;
        return _messages.splice(0, max);
      }
      // Return empty after delivering; the consumer's backoff timer prevents a tight loop
      return [];
    }),
    acknowledge: vi.fn().mockResolvedValue(undefined),
    reject: vi.fn().mockResolvedValue(undefined),
    extendVisibility: vi.fn().mockResolvedValue(undefined),
    deadLetter: vi.fn().mockResolvedValue(undefined),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  };
}

function createMessage(overrides: Partial<QueueMessage> = {}): QueueMessage {
  return {
    id: 'msg-1',
    body: JSON.stringify({
      taskId: 'task-1',
      prompt: 'Do something',
      correlationMetadata: { correlationId: 'corr-1' },
    }),
    attributes: {},
    receiveCount: 1,
    handle: 'handle-1',
    ...overrides,
  };
}

describe('AgentQueueConsumer', () => {
  let mockAdapter: ReturnType<typeof createMockAdapter>;
  let mockResultHandler: ResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockAdapter = createMockAdapter();
    mockResultHandler = {
      handle: vi.fn().mockResolvedValue(undefined),
    };
    mockProcessTask.mockResolvedValue({
      taskId: 'task-1',
      status: 'completed',
      result: 'done',
    } satisfies TaskResult);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function startAndStop(consumer: AgentQueueConsumer): Promise<void> {
    const startPromise = consumer.start();
    // Advance past the first receive + processing + backoff
    await vi.advanceTimersByTimeAsync(1100);
    await consumer.stop();
    // Advance to flush any remaining timers (stop() wait loop, pending backoff)
    await vi.advanceTimersByTimeAsync(1100);
    await startPromise;
  }

  it('polls queue adapter on start', async () => {
    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockAdapter.start).toHaveBeenCalledOnce();
    expect(mockAdapter.receive).toHaveBeenCalled();
  });

  it('delegates to task processor for each message', async () => {
    const message = createMessage();
    mockAdapter = createMockAdapter([message]);

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockProcessTask).toHaveBeenCalledOnce();
    const callArgs = mockProcessTask.mock.calls[0][0] as TaskMessage;
    expect(callArgs.taskId).toBe('task-1');
    expect(callArgs.prompt).toBe('Do something');
  });

  it('calls result handler with TaskResult + correlationMetadata', async () => {
    const message = createMessage();
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockResolvedValue({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockResultHandler.handle).toHaveBeenCalledWith(
      { taskId: 'task-1', status: 'completed', result: { answer: 42 } },
      { correlationId: 'corr-1' },
    );
  });

  it('acknowledges message after successful completion', async () => {
    const message = createMessage();
    mockAdapter = createMockAdapter([message]);

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockAdapter.acknowledge).toHaveBeenCalledOnce();
  });

  it('acknowledges message after explicit failure (no retry)', async () => {
    const message = createMessage();
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockResolvedValue({
      taskId: 'task-1',
      status: 'failed',
      reason: 'Cannot process',
    });

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    // Explicit failure (LLM called mark_task_failed) should acknowledge, not retry
    expect(mockAdapter.acknowledge).toHaveBeenCalledOnce();
    expect(mockAdapter.reject).not.toHaveBeenCalled();
  });

  it('stops polling on stop()', async () => {
    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockAdapter.stop).toHaveBeenCalledOnce();
  });

  it('dead-letters unparseable messages', async () => {
    const message = createMessage({ body: 'not valid json' });
    mockAdapter = createMockAdapter([message]);

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockAdapter.deadLetter).toHaveBeenCalledOnce();
    expect(mockProcessTask).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('rejects message on processing error for retry', async () => {
    const message = createMessage();
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('LLM crash'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
    });

    await startAndStop(consumer);

    expect(mockAdapter.reject).toHaveBeenCalledOnce();
    expect(mockAdapter.acknowledge).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('rejects message for retry when receiveCount < maxRetries', async () => {
    const message = createMessage({ receiveCount: 1 });
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('Transient failure'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
      maxRetries: 3,
    });

    await startAndStop(consumer);

    expect(mockAdapter.reject).toHaveBeenCalledOnce();
    expect(mockAdapter.deadLetter).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('dead-letters message when receiveCount >= maxRetries', async () => {
    const message = createMessage({ receiveCount: 3 });
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('Persistent failure'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
      maxRetries: 3,
    });

    await startAndStop(consumer);

    expect(mockAdapter.deadLetter).toHaveBeenCalledWith(message, 'Persistent failure');
    expect(mockAdapter.reject).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('notifies result handler on dead-letter with correlationMetadata', async () => {
    const message = createMessage({ receiveCount: 3 });
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('Persistent failure'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
      maxRetries: 3,
    });

    await startAndStop(consumer);

    expect(mockResultHandler.handle).toHaveBeenCalledWith(
      {
        taskId: 'task-1',
        status: 'failed',
        reason: 'Dead-lettered after 3 attempts: Persistent failure',
      },
      { correlationId: 'corr-1' },
    );
    consoleSpy.mockRestore();
  });

  it('uses default maxRetries of 3 when not configured', async () => {
    const message = createMessage({ receiveCount: 3 });
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('Failure'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
      // no maxRetries configured — should default to 3
    });

    await startAndStop(consumer);

    expect(mockAdapter.deadLetter).toHaveBeenCalledOnce();
    expect(mockAdapter.reject).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('respects custom maxRetries config', async () => {
    const message = createMessage({ receiveCount: 5 });
    mockAdapter = createMockAdapter([message]);
    mockProcessTask.mockRejectedValue(new Error('Still failing'));

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: mockAdapter,
      resultHandler: mockResultHandler,
      maxRetries: 5,
    });

    await startAndStop(consumer);

    expect(mockAdapter.deadLetter).toHaveBeenCalledWith(message, 'Still failing');
    expect(mockAdapter.reject).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
