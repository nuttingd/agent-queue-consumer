import { describe, it, expect, vi, beforeEach } from 'vitest';

// --- BullMQ mocks ---
// vi.mock factory is hoisted, so we use vi.hoisted to create mock instances
// that can be referenced both inside the factory and in tests.

const {
  mockWorkerInstance,
  mockQueueInstance,
  mockDlqQueueInstance,
  MockWorker,
  MockQueue,
  queueCallCounter,
} = vi.hoisted(() => {
  const mockWorkerInstance = {
    waitUntilReady: vi.fn().mockResolvedValue(undefined),
    getNextJob: vi.fn().mockResolvedValue(null),
    close: vi.fn().mockResolvedValue(undefined),
  };

  const mockQueueInstance = {
    add: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };

  const mockDlqQueueInstance = {
    add: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };

  const queueCallCounter = { value: 0 };

  const MockWorker = vi.fn().mockReturnValue(mockWorkerInstance);
  const MockQueue = vi.fn().mockImplementation(() => {
    queueCallCounter.value++;
    return queueCallCounter.value === 1 ? mockQueueInstance : mockDlqQueueInstance;
  });

  return {
    mockWorkerInstance,
    mockQueueInstance,
    mockDlqQueueInstance,
    MockWorker,
    MockQueue,
    queueCallCounter,
  };
});

vi.mock('bullmq', () => ({
  Worker: MockWorker,
  Queue: MockQueue,
}));

import { BullMqQueueAdapter } from '../../../src/adapters/bullmq/bullmq-queue-adapter.js';
import type { QueueMessage } from '../../../src/types/index.js';

function createMockJob(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1',
    name: 'test-job',
    data: { foo: 'bar' },
    attemptsMade: 0,
    moveToCompleted: vi.fn().mockResolvedValue(undefined),
    moveToFailed: vi.fn().mockResolvedValue(undefined),
    extendLock: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const defaultConfig = {
  queueName: 'test-queue',
  connection: { host: 'localhost', port: 6379 },
};

describe('BullMqQueueAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queueCallCounter.value = 0;
  });

  describe('constructor', () => {
    it('creates a Worker with autorun:false when no worker provided', () => {
      new BullMqQueueAdapter(defaultConfig);

      expect(MockWorker).toHaveBeenCalledWith('test-queue', null, {
        autorun: false,
        connection: { host: 'localhost', port: 6379 },
        lockDuration: 30000,
        stalledInterval: 30000,
        drainDelay: 5,
      });
    });

    it('uses config.worker if provided', () => {
      const customWorker = mockWorkerInstance as unknown;
      MockWorker.mockClear();

      new BullMqQueueAdapter({
        ...defaultConfig,
        worker: customWorker as any,
      });

      expect(MockWorker).not.toHaveBeenCalled();
    });

    it('creates a Queue with the configured queue name', () => {
      new BullMqQueueAdapter(defaultConfig);

      expect(MockQueue).toHaveBeenCalledWith('test-queue', {
        connection: { host: 'localhost', port: 6379 },
      });
    });

    it('creates a DLQ queue when deadLetterQueueName is configured', () => {
      new BullMqQueueAdapter({
        ...defaultConfig,
        deadLetterQueueName: 'test-dlq',
      });

      expect(MockQueue).toHaveBeenCalledTimes(2);
      expect(MockQueue).toHaveBeenCalledWith('test-dlq', {
        connection: { host: 'localhost', port: 6379 },
      });
    });

    it('does not create a DLQ queue when deadLetterQueueName is not configured', () => {
      new BullMqQueueAdapter(defaultConfig);

      expect(MockQueue).toHaveBeenCalledTimes(1);
    });

    it('applies custom lockDuration, stalledInterval, and drainDelay', () => {
      new BullMqQueueAdapter({
        ...defaultConfig,
        lockDuration: 60000,
        stalledInterval: 15000,
        drainDelay: 10,
      });

      expect(MockWorker).toHaveBeenCalledWith('test-queue', null, {
        autorun: false,
        connection: { host: 'localhost', port: 6379 },
        lockDuration: 60000,
        stalledInterval: 15000,
        drainDelay: 10,
      });
    });
  });

  describe('start', () => {
    it('calls worker.waitUntilReady', async () => {
      const adapter = new BullMqQueueAdapter(defaultConfig);

      await adapter.start();

      expect(mockWorkerInstance.waitUntilReady).toHaveBeenCalledOnce();
    });
  });

  describe('stop', () => {
    it('closes the worker and main queue', async () => {
      const adapter = new BullMqQueueAdapter(defaultConfig);

      await adapter.stop();

      expect(mockWorkerInstance.close).toHaveBeenCalledOnce();
      expect(mockQueueInstance.close).toHaveBeenCalledOnce();
    });

    it('closes the DLQ queue when configured', async () => {
      const adapter = new BullMqQueueAdapter({
        ...defaultConfig,
        deadLetterQueueName: 'test-dlq',
      });

      await adapter.stop();

      expect(mockWorkerInstance.close).toHaveBeenCalledOnce();
      expect(mockQueueInstance.close).toHaveBeenCalledOnce();
      expect(mockDlqQueueInstance.close).toHaveBeenCalledOnce();
    });

    it('does not attempt to close DLQ when not configured', async () => {
      const adapter = new BullMqQueueAdapter(defaultConfig);

      await adapter.stop();

      expect(mockDlqQueueInstance.close).not.toHaveBeenCalled();
    });
  });

  describe('receive', () => {
    it('calls worker.getNextJob for each slot up to maxMessages', async () => {
      const job1 = createMockJob({ id: 'job-1', name: 'task-a' });
      const job2 = createMockJob({ id: 'job-2', name: 'task-b' });
      mockWorkerInstance.getNextJob
        .mockResolvedValueOnce(job1)
        .mockResolvedValueOnce(job2)
        .mockResolvedValueOnce(null);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(3);

      expect(mockWorkerInstance.getNextJob).toHaveBeenCalledTimes(3);
      expect(messages).toHaveLength(2);
    });

    it('breaks early when getNextJob returns null', async () => {
      mockWorkerInstance.getNextJob.mockResolvedValueOnce(null);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(5);

      expect(mockWorkerInstance.getNextJob).toHaveBeenCalledTimes(1);
      expect(messages).toHaveLength(0);
    });

    it('maps object job data to JSON string in body', async () => {
      const job = createMockJob({ data: { key: 'value' } });
      mockWorkerInstance.getNextJob.mockResolvedValueOnce(job);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(1);

      expect(messages[0].body).toBe(JSON.stringify({ key: 'value' }));
    });

    it('uses string job data directly as body', async () => {
      const job = createMockJob({ data: 'plain-string-body' });
      mockWorkerInstance.getNextJob.mockResolvedValueOnce(job);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(1);

      expect(messages[0].body).toBe('plain-string-body');
    });

    it('returns correctly shaped QueueMessage objects', async () => {
      const job = createMockJob({
        id: 'job-42',
        name: 'process-task',
        data: { prompt: 'hello' },
        attemptsMade: 3,
      });
      mockWorkerInstance.getNextJob.mockResolvedValueOnce(job);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(1);

      expect(messages).toHaveLength(1);
      const msg = messages[0];
      expect(msg.id).toBe('job-42');
      expect(msg.body).toBe(JSON.stringify({ prompt: 'hello' }));
      expect(msg.attributes).toEqual({ jobName: 'process-task' });
      expect(msg.receiveCount).toBe(3);
      expect(msg.handle).toEqual({ job, token: expect.any(String) });
    });

    it('defaults id to empty string when job.id is undefined', async () => {
      const job = createMockJob({ id: undefined });
      mockWorkerInstance.getNextJob.mockResolvedValueOnce(job);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(1);

      expect(messages[0].id).toBe('');
    });

    it('passes a unique token to each getNextJob call', async () => {
      const job1 = createMockJob({ id: 'j1' });
      const job2 = createMockJob({ id: 'j2' });
      mockWorkerInstance.getNextJob
        .mockResolvedValueOnce(job1)
        .mockResolvedValueOnce(job2);

      const adapter = new BullMqQueueAdapter(defaultConfig);
      const messages = await adapter.receive(2);

      const token1 = mockWorkerInstance.getNextJob.mock.calls[0][0] as string;
      const token2 = mockWorkerInstance.getNextJob.mock.calls[1][0] as string;
      expect(token1).not.toBe(token2);

      // Tokens in the handles should match those passed to getNextJob
      const handle1 = messages[0].handle as { token: string };
      const handle2 = messages[1].handle as { token: string };
      expect(handle1.token).toBe(token1);
      expect(handle2.token).toBe(token2);
    });
  });

  describe('acknowledge', () => {
    it('calls job.moveToCompleted with correct arguments', async () => {
      const job = createMockJob();
      const token = 'ack-token';
      const message: QueueMessage = {
        id: 'job-1',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token },
      };

      const adapter = new BullMqQueueAdapter(defaultConfig);
      await adapter.acknowledge(message);

      expect(job.moveToCompleted).toHaveBeenCalledWith('completed', token, false);
    });
  });

  describe('reject', () => {
    it('calls job.moveToFailed with Error("rejected")', async () => {
      const job = createMockJob();
      const token = 'reject-token';
      const message: QueueMessage = {
        id: 'job-1',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token },
      };

      const adapter = new BullMqQueueAdapter(defaultConfig);
      await adapter.reject(message);

      expect(job.moveToFailed).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'rejected' }),
        token,
        false,
      );
    });
  });

  describe('extendVisibility', () => {
    it('calls job.extendLock with token and seconds converted to milliseconds', async () => {
      const job = createMockJob();
      const token = 'extend-token';
      const message: QueueMessage = {
        id: 'job-1',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token },
      };

      const adapter = new BullMqQueueAdapter(defaultConfig);
      await adapter.extendVisibility(message, 45);

      expect(job.extendLock).toHaveBeenCalledWith(token, 45000);
    });
  });

  describe('deadLetter', () => {
    it('adds to DLQ and moves job to failed when DLQ is configured', async () => {
      const adapter = new BullMqQueueAdapter({
        ...defaultConfig,
        deadLetterQueueName: 'test-dlq',
      });

      const job = createMockJob({ id: 'job-99', data: { task: 'work' } });
      const token = 'dl-token';
      const message: QueueMessage = {
        id: 'job-99',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 5,
        handle: { job, token },
      };

      await adapter.deadLetter(message, 'max retries exceeded');

      expect(mockDlqQueueInstance.add).toHaveBeenCalledWith('dead-letter', {
        originalJobId: 'job-99',
        originalData: { task: 'work' },
        reason: 'max retries exceeded',
      });
      expect(job.moveToFailed).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'max retries exceeded' }),
        token,
        false,
      );
    });

    it('calls DLQ add before moveToFailed', async () => {
      const adapter = new BullMqQueueAdapter({
        ...defaultConfig,
        deadLetterQueueName: 'test-dlq',
      });

      const callOrder: string[] = [];
      const job = createMockJob({
        id: 'job-order',
        moveToFailed: vi.fn().mockImplementation(async () => {
          callOrder.push('moveToFailed');
        }),
      });
      mockDlqQueueInstance.add.mockImplementation(async () => {
        callOrder.push('dlqAdd');
      });

      const message: QueueMessage = {
        id: 'job-order',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token: 'token' },
      };

      await adapter.deadLetter(message, 'reason');

      expect(callOrder).toEqual(['dlqAdd', 'moveToFailed']);
    });

    it('warns and moves job to failed when no DLQ is configured', async () => {
      const adapter = new BullMqQueueAdapter(defaultConfig);

      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const job = createMockJob({ id: 'job-no-dlq' });
      const token = 'no-dlq-token';
      const message: QueueMessage = {
        id: 'job-no-dlq',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token },
      };

      await adapter.deadLetter(message, 'something went wrong');

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('No dead-letter queue configured'),
      );
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('job-no-dlq'),
      );
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('something went wrong'),
      );
      expect(job.moveToFailed).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'something went wrong' }),
        token,
        false,
      );

      consoleWarnSpy.mockRestore();
    });

    it('does not call DLQ add when no DLQ is configured', async () => {
      const adapter = new BullMqQueueAdapter(defaultConfig);

      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const job = createMockJob();
      const message: QueueMessage = {
        id: 'job-1',
        body: '{}',
        attributes: { jobName: 'test' },
        receiveCount: 0,
        handle: { job, token: 'token' },
      };

      await adapter.deadLetter(message, 'fail');

      expect(mockDlqQueueInstance.add).not.toHaveBeenCalled();

      vi.restoreAllMocks();
    });
  });
});
