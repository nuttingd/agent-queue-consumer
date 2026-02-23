export class ConcurrencyManager {
  private readonly max: number;
  private active: number = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(maxConcurrency: number) {
    this.max = maxConcurrency;
  }

  async acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    // Wait for a slot to free up
    return new Promise<void>((resolve) => {
      this.waiters.push(() => {
        this.active++;
        resolve();
      });
    });
  }

  release(): void {
    this.active--;
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }

  availableSlots(): number {
    return this.max - this.active;
  }

  activeCount(): number {
    return this.active;
  }
}
