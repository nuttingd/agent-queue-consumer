import { describe, it, expect, vi } from 'vitest';
import { ResponseQueueResultHandler } from '../../../src/handlers/response-queue-result-handler.js';

describe('ResponseQueueResultHandler', () => {
  it('sends JSON with TaskResult and correlationMetadata', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const handler = new ResponseQueueResultHandler(send);

    await handler.handle(
      { taskId: 'task-1', status: 'completed', result: { answer: 42 } },
      { correlationId: 'corr-1', callbackUrl: 'http://example.com' },
    );

    expect(send).toHaveBeenCalledOnce();
    const payload = JSON.parse(send.mock.calls[0][0] as string);
    expect(payload.result).toEqual({
      taskId: 'task-1',
      status: 'completed',
      result: { answer: 42 },
    });
    expect(payload.correlationMetadata).toEqual({
      correlationId: 'corr-1',
      callbackUrl: 'http://example.com',
    });
  });

  it('handles failed results', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const handler = new ResponseQueueResultHandler(send);

    await handler.handle(
      { taskId: 'task-2', status: 'failed', reason: 'timeout' },
      { correlationId: 'corr-2' },
    );

    expect(send).toHaveBeenCalledOnce();
    const payload = JSON.parse(send.mock.calls[0][0] as string);
    expect(payload.result.status).toBe('failed');
    expect(payload.result.reason).toBe('timeout');
  });

  it('does not throw on transient send errors', async () => {
    const send = vi.fn().mockRejectedValue(new Error('Network error'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = new ResponseQueueResultHandler(send);

    await expect(
      handler.handle({ taskId: 'task-3', status: 'completed' }, {}),
    ).resolves.toBeUndefined();

    expect(consoleSpy).toHaveBeenCalledOnce();
    consoleSpy.mockRestore();
  });
});
