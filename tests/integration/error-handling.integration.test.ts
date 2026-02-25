import { describe, it, expect, vi, beforeEach } from 'vitest';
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

describe('Error Handling Integration', () => {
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
    await delay(50);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();
    consoleErrSpy.mockRestore();
  }

  it('retries a message that fails processing and eventually dead-letters', async () => {
    adapter.enqueue(
      JSON.stringify({
        taskId: 'retry-task',
        prompt: 'Will fail',
        correlationMetadata: { correlationId: 'corr-retry' },
      }),
    );

    mockProcessTask.mockRejectedValue(new Error('LLM crash'));

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      maxRetries: 3,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const startPromise = consumer.start();
    // Allow enough time for 3+ poll cycles (1000ms backoff between each)
    await delay(3500);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();
    consoleErrSpy.mockRestore();

    // Message should be dead-lettered after exhausting retries
    expect(adapter.deadLettered).toHaveLength(1);
    expect(adapter.deadLettered[0].reason).toContain('LLM crash');

    // Result handler should be notified of the failure with correlation metadata
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].result.status).toBe('failed');
    expect(resultHandler.handled[0].correlationMetadata).toEqual({
      correlationId: 'corr-retry',
    });

    // Message should not be left in the queue
    expect(adapter.messages).toHaveLength(0);
  }, 10000);

  it('dead-letters parse errors without retry', async () => {
    adapter.enqueue('not valid json');

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      maxRetries: 3,
    });

    await startProcessAndStop(consumer);

    // Should be dead-lettered immediately (no retry for parse errors)
    expect(adapter.deadLettered).toHaveLength(1);
    expect(adapter.deadLettered[0].reason).toContain('invalid JSON');

    // processTask should never be called for unparseable messages
    expect(mockProcessTask).not.toHaveBeenCalled();

    // Result handler should not be called for parse errors
    expect(resultHandler.handled).toHaveLength(0);
  });

  it('notifies result handler with correlationMetadata on retry exhaustion', async () => {
    const correlationMetadata = {
      correlationId: 'corr-exhaust',
      callbackUrl: 'https://api.example.com/webhook',
      routingKey: 'priority-1',
    };

    adapter.enqueue(
      JSON.stringify({
        taskId: 'exhaust-task',
        prompt: 'Will exhaust retries',
        correlationMetadata,
      }),
    );

    mockProcessTask.mockRejectedValue(new Error('Persistent failure'));

    const consumer = new AgentQueueConsumer({
      queueAdapter: adapter,
      resultHandler,
      maxRetries: 2,
    });

    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const startPromise = consumer.start();
    // Allow enough time for 2 retries (2 × ~1000ms backoff + processing time)
    await delay(2500);
    await consumer.stop();
    await startPromise;

    consoleSpy.mockRestore();
    consoleErrSpy.mockRestore();

    // Result handler should be notified with full correlation metadata
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].result.status).toBe('failed');
    expect(resultHandler.handled[0].correlationMetadata).toEqual(correlationMetadata);
  }, 10000);
});
