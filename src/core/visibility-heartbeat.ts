import type { QueueAdapter, QueueMessage } from '../types/index.js';

export class VisibilityHeartbeat {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly adapter: QueueAdapter,
    private readonly message: QueueMessage,
    private readonly intervalMs: number,
    private readonly extensionSeconds: number,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      try {
        await this.adapter.extendVisibility(this.message, this.extensionSeconds);
      } catch (error) {
        console.warn(
          `[VisibilityHeartbeat] Failed to extend visibility for message ${this.message.id}:`,
          error,
        );
      }
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
