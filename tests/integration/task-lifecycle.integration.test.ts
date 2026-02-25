import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TaskResult } from '../../src/types/index.js';
import { InMemoryQueueAdapter } from '../../src/testing/fakes/in-memory-queue-adapter.js';
import { RecordingResultHandler } from '../../src/testing/fakes/recording-result-handler.js';
import { AgentQueueConsumer } from '../../src/core/consumer.js';

// Mock processTask to avoid actual LLM calls
vi.mock('../../src/core/task-processor.js', () => ({
  processTask: vi.fn(),
}));

// Also mock the SDK to prevent loading the massive Claude Code CLI bundle
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({}));

import { processTask } from '../../src/core/task-processor.js';

const mockProcessTask = processTask as ReturnType<typeof vi.fn>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Task Lifecycle Integration', () => {
  let adapter: InMemoryQueueAdapter;
  let resultHandler: RecordingResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new InMemoryQueueAdapter();
    resultHandler = new RecordingResultHandler();
  });

  async function startProcessAndStop(consumer: AgentQueueConsumer): Promise<void> {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const startPromise = consumer.start();
    // Wait for the message to be processed (all mocks resolve instantly)
    await delay(50);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();
    consoleErrSpy.mockRestore();
  }

  it('processes a completed task end-to-end', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-1',
        prompt: 'Calculate 2+2',
        correlationMetadata: { correlationId: 'corr-1', callbackUrl: 'http://internal/callback' },
      }),
    );

    mockProcessTask.mockResolvedValue({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 4 },
    } satisfies TaskResult);

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    await startProcessAndStop(consumer);

    // Verify result handler received result with correlation metadata
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 4 },
    });
    expect(resultHandler.handled[0].correlationMetadata).toEqual({
      correlationId: 'corr-1',
      callbackUrl: 'http://internal/callback',
    });

    // Verify message removed from queue (acknowledged)
    expect(adapter.messages).toHaveLength(0);
    expect(adapter.inFlight).toHaveLength(0);
    expect(adapter.deadLettered).toHaveLength(0);
  });

  it('processes a failed task end-to-end', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-2',
        prompt: 'Impossible task',
        correlationMetadata: { correlationId: 'corr-2' },
      }),
    );

    mockProcessTask.mockResolvedValue({
      taskId: 'task-2',
      status: 'failed',
      reason: 'Cannot process this request',
    } satisfies TaskResult);

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    await startProcessAndStop(consumer);

    // Verify result handler received failure with correlation metadata
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].result.status).toBe('failed');
    expect(resultHandler.handled[0].result.reason).toBe('Cannot process this request');
    expect(resultHandler.handled[0].correlationMetadata).toEqual({
      correlationId: 'corr-2',
    });

    // Explicit failure = acknowledged (not retried)
    expect(adapter.messages).toHaveLength(0);
    expect(adapter.inFlight).toHaveLength(0);
  });

  it('dead-letters unparseable messages without retry', async () => {
    adapter.enqueue('this is not valid JSON');

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    await startProcessAndStop(consumer);

    // Should not process via LLM
    expect(mockProcessTask).not.toHaveBeenCalled();

    // Should be dead-lettered
    expect(adapter.deadLettered).toHaveLength(1);
    expect(adapter.deadLettered[0].reason).toContain('invalid JSON');

    // Result handler should not be called for parse errors
    expect(resultHandler.handled).toHaveLength(0);
  });

  it('preserves correlation metadata through the full pipeline', async () => {
    const correlationMetadata = {
      correlationId: 'unique-corr-id',
      callbackUrl: 'https://api.example.com/webhook',
      sourceQueue: 'task-queue-prod',
      routingKey: 'priority-1',
    };

    adapter.enqueue(
      JSON.stringify({
        taskId: 'task-4',
        prompt: 'Process this',
        correlationMetadata,
      }),
    );

    mockProcessTask.mockResolvedValue({
      taskId: 'task-4',
      status: 'completed',
      result: 'done',
    });

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
    });

    await startProcessAndStop(consumer);

    // Verify ALL correlation metadata fields arrive at result handler
    expect(resultHandler.handled[0].correlationMetadata).toEqual(correlationMetadata);
  });
});
