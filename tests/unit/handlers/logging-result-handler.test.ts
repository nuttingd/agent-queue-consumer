import { describe, it, expect, vi } from 'vitest';
import { LoggingResultHandler } from '../../../src/handlers/logging-result-handler.js';

describe('LoggingResultHandler', () => {
  const handler = new LoggingResultHandler();

  it('logs completed result with correlation metadata', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handler.handle(
      { taskId: 'task-1', status: 'completed', result: { answer: 42 } },
      { correlationId: 'corr-1' },
    );

    expect(consoleSpy).toHaveBeenCalledOnce();
    const logArg = consoleSpy.mock.calls[0][1] as string;
    expect(logArg).toContain('"taskId":"task-1"');
    expect(logArg).toContain('"status":"completed"');
    expect(logArg).toContain('"correlationId":"corr-1"');

    consoleSpy.mockRestore();
  });

  it('logs failed result with correlation metadata', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await handler.handle(
      { taskId: 'task-2', status: 'failed', reason: 'timeout' },
      { correlationId: 'corr-2' },
    );

    expect(consoleSpy).toHaveBeenCalledOnce();
    const logArg = consoleSpy.mock.calls[0][1] as string;
    expect(logArg).toContain('"status":"failed"');
    expect(logArg).toContain('"reason":"timeout"');

    consoleSpy.mockRestore();
  });

  it('does not throw', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(
      handler.handle({ taskId: 'task-1', status: 'completed' }, {}),
    ).resolves.toBeUndefined();
    consoleSpy.mockRestore();
  });
});
