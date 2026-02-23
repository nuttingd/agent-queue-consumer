import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { VisibilityHeartbeat } from '../../../src/core/visibility-heartbeat.js';
import type { QueueAdapter, QueueMessage } from '../../../src/types/index.js';

describe('VisibilityHeartbeat', () => {
  let mockAdapter: QueueAdapter;
  let message: QueueMessage;

  beforeEach(() => {
    vi.useFakeTimers();
    mockAdapter = {
      receive: vi.fn(),
      acknowledge: vi.fn(),
      reject: vi.fn(),
      extendVisibility: vi.fn().mockResolvedValue(undefined),
      deadLetter: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    message = {
      id: 'msg-1',
      body: '{}',
      attributes: {},
      receiveCount: 1,
      handle: 'handle-1',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls extendVisibility at configured interval', async () => {
    const heartbeat = new VisibilityHeartbeat(mockAdapter, message, 1000, 30);
    heartbeat.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledTimes(1);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledWith(message, 30);

    await vi.advanceTimersByTimeAsync(1000);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledTimes(2);

    heartbeat.stop();
  });

  it('stops on dispose', async () => {
    const heartbeat = new VisibilityHeartbeat(mockAdapter, message, 1000, 30);
    heartbeat.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledTimes(1);

    heartbeat.stop();

    await vi.advanceTimersByTimeAsync(3000);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledTimes(1);
  });

  it('logs but does not throw if extendVisibility fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    (mockAdapter.extendVisibility as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Network error'),
    );

    const heartbeat = new VisibilityHeartbeat(mockAdapter, message, 1000, 30);
    heartbeat.start();

    await vi.advanceTimersByTimeAsync(1000);

    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0][0]).toContain('Failed to extend visibility');

    heartbeat.stop();
    warnSpy.mockRestore();
  });

  it('does not start multiple timers', async () => {
    const heartbeat = new VisibilityHeartbeat(mockAdapter, message, 1000, 30);
    heartbeat.start();
    heartbeat.start(); // Should be no-op

    await vi.advanceTimersByTimeAsync(1000);
    expect(mockAdapter.extendVisibility).toHaveBeenCalledTimes(1);

    heartbeat.stop();
  });

  it('stop is safe to call multiple times', () => {
    const heartbeat = new VisibilityHeartbeat(mockAdapter, message, 1000, 30);
    heartbeat.start();
    heartbeat.stop();
    heartbeat.stop(); // Should not throw
  });
});
