import { describe, it, expect } from 'vitest';
import { ConcurrencyManager } from '../../../src/core/concurrency-manager.js';

describe('ConcurrencyManager', () => {
  it('acquire returns immediately when slots available', async () => {
    const manager = new ConcurrencyManager(3);

    await manager.acquire();

    expect(manager.activeCount()).toBe(1);
    expect(manager.availableSlots()).toBe(2);
  });

  it('acquire blocks when all slots taken', async () => {
    const manager = new ConcurrencyManager(1);

    await manager.acquire();

    let secondResolved = false;
    const secondPromise = manager.acquire().then(() => {
      secondResolved = true;
    });

    // Give microtasks a chance to run
    await Promise.resolve();
    expect(secondResolved).toBe(false);

    manager.release();

    await secondPromise;
    expect(secondResolved).toBe(true);
  });

  it('release frees a slot', async () => {
    const manager = new ConcurrencyManager(2);

    await manager.acquire();
    await manager.acquire();
    expect(manager.availableSlots()).toBe(0);

    manager.release();

    expect(manager.availableSlots()).toBe(1);
  });

  it('availableSlots returns correct count', async () => {
    const manager = new ConcurrencyManager(3);

    await manager.acquire();
    await manager.acquire();
    expect(manager.availableSlots()).toBe(1);

    manager.release();
    expect(manager.availableSlots()).toBe(2);
  });

  it('concurrent acquire calls resolve in order', async () => {
    const manager = new ConcurrencyManager(1);
    const order: number[] = [];

    // First acquire takes the only slot
    await manager.acquire();

    // Second and third acquire will block
    const secondPromise = manager.acquire().then(() => {
      order.push(2);
    });
    const thirdPromise = manager.acquire().then(() => {
      order.push(3);
    });

    // Release first slot → second should resolve
    manager.release();
    await secondPromise;

    // Release second slot → third should resolve
    manager.release();
    await thirdPromise;

    expect(order).toEqual([2, 3]);
  });
});
