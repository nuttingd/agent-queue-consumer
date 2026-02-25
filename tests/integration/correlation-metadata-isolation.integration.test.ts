import { describe, it, expect, vi, beforeEach } from 'vitest';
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

describe('Correlation Metadata Isolation', () => {
  let adapter: InMemoryQueueAdapter;
  let resultHandler: RecordingResultHandler;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new InMemoryQueueAdapter();
    resultHandler = new RecordingResultHandler();
  });

  it('correlationMetadata is preserved in TaskMessage but never in LLM prompt', async () => {
    const correlationMetadata = {
      correlationId: 'secret-corr-id',
      callbackUrl: 'https://internal.api/webhook',
      routingKey: 'priority-queue-1',
    };

    adapter.enqueue(
      JSON.stringify({
        taskId: 'isolation-test',
        prompt: 'Process this task',
        contextMetadata: { publicKey: 'visible-data' },
        correlationMetadata,
        systemPrompt: 'You are a test helper',
      }),
    );

    mockProcessTask.mockImplementation(async (task: any) => {
      // Verify the TaskMessage has correlationMetadata (the consumer needs it for result routing)
      expect(task.correlationMetadata).toEqual(correlationMetadata);

      // Verify LLM-visible fields do NOT contain correlation data
      const promptStr = JSON.stringify(task.prompt);
      expect(promptStr).not.toContain('secret-corr-id');
      expect(promptStr).not.toContain('internal.api');
      expect(promptStr).not.toContain('priority-queue-1');

      if (task.systemPrompt) {
        expect(task.systemPrompt).not.toContain('secret-corr-id');
      }

      if (task.contextMetadata) {
        const contextStr = JSON.stringify(task.contextMetadata);
        expect(contextStr).not.toContain('secret-corr-id');
        expect(contextStr).not.toContain('internal.api');
      }

      return { taskId: task.taskId, status: 'completed', result: 'done' };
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

    // Verify result handler received the correlation metadata intact
    expect(resultHandler.handled).toHaveLength(1);
    expect(resultHandler.handled[0].correlationMetadata).toEqual(correlationMetadata);
    expect(mockProcessTask).toHaveBeenCalledOnce();
  });
});
