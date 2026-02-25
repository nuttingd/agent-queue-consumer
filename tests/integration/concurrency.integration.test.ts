import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TaskResult } from '../../src/types/index.js';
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

describe('Concurrency Integration', () => {
  let adapter: InMemoryQueueAdapter;
  let resultHandler: RecordingResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new InMemoryQueueAdapter();
    resultHandler = new RecordingResultHandler();
  });

  it('processes multiple messages concurrently', async () => {
    // Enqueue 5 messages with different taskIds
    for (let i = 1; i <= 5; i++) {
      adapter.enqueue(
        JSON.stringify({
          taskId: `task-${i}`,
          prompt: `Do task ${i}`,
          correlationMetadata: { correlationId: `corr-${i}` },
        }),
      );
    }

    // Track peak concurrent processing
    let currentConcurrent = 0;
    let peakConcurrent = 0;

    mockProcessTask.mockImplementation(async (taskMessage: { taskId: string }) => {
      currentConcurrent++;
      if (currentConcurrent > peakConcurrent) {
        peakConcurrent = currentConcurrent;
      }
      await delay(200);
      currentConcurrent--;
      return {
        taskId: taskMessage.taskId,
        status: 'completed',
        result: 'done',
      } satisfies TaskResult;
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      concurrency: 3,
    });

    const startPromise = consumer.start();
    await delay(2000);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();

    // All 5 results should have been handled
    expect(resultHandler.handled).toHaveLength(5);
    // Peak concurrency should have been at most 3
    expect(peakConcurrent).toBeLessThanOrEqual(3);
    // Peak concurrency should have been more than 1 (actual concurrent processing)
    expect(peakConcurrent).toBeGreaterThan(1);
  }, 10000);

  it('graceful shutdown waits for in-progress tasks', async () => {
    // Enqueue 3 messages
    for (let i = 1; i <= 3; i++) {
      adapter.enqueue(
        JSON.stringify({
          taskId: `task-${i}`,
          prompt: `Do task ${i}`,
          correlationMetadata: { correlationId: `corr-${i}` },
        }),
      );
    }

    mockProcessTask.mockImplementation(async (taskMessage: { taskId: string }) => {
      await delay(500);
      return {
        taskId: taskMessage.taskId,
        status: 'completed',
        result: 'done',
      } satisfies TaskResult;
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      concurrency: 3,
      shutdownTimeout: 5000,
    });

    const startPromise = consumer.start();
    // Wait long enough for processing to start but not finish
    await delay(100);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();

    // All 3 results should have been delivered (tasks completed before shutdown)
    expect(resultHandler.handled).toHaveLength(3);
    // All messages should be acknowledged (removed from queue)
    expect(adapter.messages).toHaveLength(0);
  }, 10000);

  it('defaults to concurrency 1 when not configured', async () => {
    // Enqueue 3 messages
    for (let i = 1; i <= 3; i++) {
      adapter.enqueue(
        JSON.stringify({
          taskId: `task-${i}`,
          prompt: `Do task ${i}`,
          correlationMetadata: { correlationId: `corr-${i}` },
        }),
      );
    }

    // Track peak concurrent processing
    let currentConcurrent = 0;
    let peakConcurrent = 0;

    mockProcessTask.mockImplementation(async (taskMessage: { taskId: string }) => {
      currentConcurrent++;
      if (currentConcurrent > peakConcurrent) {
        peakConcurrent = currentConcurrent;
      }
      await delay(100);
      currentConcurrent--;
      return {
        taskId: taskMessage.taskId,
        status: 'completed',
        result: 'done',
      } satisfies TaskResult;
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    // No concurrency config — should default to 1
    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    const startPromise = consumer.start();
    // With concurrency=1 and 100ms tasks, each task needs ~1s (backoff between polls)
    await delay(4000);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();

    // Peak concurrency should be exactly 1
    expect(peakConcurrent).toBe(1);
    // All 3 results should have been handled
    expect(resultHandler.handled).toHaveLength(3);
  }, 10000);
});
