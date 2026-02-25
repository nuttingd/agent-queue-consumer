import type { QueueMessage, TaskMessage, TaskResult } from '../../types/index.js';

export function createQueueMessage(overrides: Partial<QueueMessage> = {}): QueueMessage {
  return {
    id: 'msg-1',
    body: JSON.stringify({
      taskId: 'task-1',
      prompt: 'Test prompt',
      correlationMetadata: { correlationId: 'corr-1' },
    }),
    attributes: {},
    receiveCount: 1,
    handle: 'handle-1',
    ...overrides,
  };
}

export function createTaskMessage(overrides: Partial<TaskMessage> = {}): TaskMessage {
  return {
    taskId: 'task-1',
    prompt: 'Test prompt',
    correlationMetadata: { correlationId: 'corr-1' },
    ...overrides,
  };
}

export function createTaskResult(overrides: Partial<TaskResult> = {}): TaskResult {
  return {
    taskId: 'task-1',
    status: 'completed',
    result: 'Task done',
    ...overrides,
  };
}
