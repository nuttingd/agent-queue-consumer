import { vi } from 'vitest';
import { describeQueueAdapter } from '../../src/testing/contract/queue-adapter.contract-tests.js';

// ---------------------------------------------------------------------------
// In-memory BullMQ simulation
// ---------------------------------------------------------------------------

interface MockJob {
  id: string;
  name: string;
  data: string;
  attemptsMade: number;
  moveToCompleted: (returnValue: unknown, token: string, fetchNext?: boolean) => Promise<void>;
  moveToFailed: (err: Error, token: string, fetchNext?: boolean) => Promise<void>;
  extendLock: (token: string, duration: number) => Promise<void>;
}

let pendingJobs: MockJob[];
let completedJobs: Set<string>;
let failedJobs: Set<string>;
let deadLetteredJobs: Set<string>;
let dlqJobs: MockJob[];
let nextJobId: number;

function resetState() {
  pendingJobs = [];
  completedJobs = new Set();
  failedJobs = new Set();
  deadLetteredJobs = new Set();
  dlqJobs = [];
  nextJobId = 1;
}

function createMockJob(body: string): MockJob {
  const id = String(nextJobId++);
  const job: MockJob = {
    id,
    name: 'default',
    data: body,
    attemptsMade: 0,
    moveToCompleted: async (_returnValue: unknown, _token: string) => {
      completedJobs.add(job.id);
    },
    moveToFailed: async (_err: Error, _token: string) => {
      failedJobs.add(job.id);
      // Only re-enqueue if the job was not dead-lettered
      if (!deadLetteredJobs.has(job.id)) {
        job.attemptsMade += 1;
        pendingJobs.push(job);
      }
    },
    extendLock: async (_token: string, _duration: number) => {
      // no-op
    },
  };
  return job;
}

// ---------------------------------------------------------------------------
// Mock bullmq module
// ---------------------------------------------------------------------------

vi.mock('bullmq', () => {
  const MockWorker = vi.fn().mockImplementation(() => ({
    waitUntilReady: vi.fn().mockResolvedValue(undefined),
    getNextJob: vi.fn().mockImplementation(async (_token: string) => {
      const job = pendingJobs.shift();
      return job ?? null;
    }),
    close: vi.fn().mockResolvedValue(undefined),
  }));

  const MockQueue = vi.fn().mockImplementation(() => ({
    add: vi.fn().mockImplementation(async (_name: string, data: unknown) => {
      // DLQ add: mark the original job as dead-lettered so moveToFailed won't re-enqueue
      if (data && typeof data === 'object' && 'originalJobId' in data) {
        deadLetteredJobs.add(String((data as { originalJobId: string }).originalJobId));
      }
      const job = createMockJob(typeof data === 'string' ? data : JSON.stringify(data));
      dlqJobs.push(job);
    }),
    close: vi.fn().mockResolvedValue(undefined),
  }));

  return { Worker: MockWorker, Queue: MockQueue };
});

// Import the adapter AFTER the mock is set up
const { BullMqQueueAdapter } = await import(
  '../../src/adapters/bullmq/bullmq-queue-adapter.js'
);

// ---------------------------------------------------------------------------
// Contract tests
// ---------------------------------------------------------------------------

describeQueueAdapter({
  createInstance: () => {
    resetState();
    return new BullMqQueueAdapter({
      queueName: 'test-queue',
      connection: { host: 'localhost', port: 6379 },
      deadLetterQueueName: 'test-dlq',
    });
  },
  enqueueMessage: async (body: string) => {
    pendingJobs.push(createMockJob(body));
  },
});
