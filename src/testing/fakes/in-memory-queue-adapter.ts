import type { QueueAdapter, QueueMessage } from '../../types/index.js';

export class InMemoryQueueAdapter implements QueueAdapter {
  public messages: QueueMessage[] = [];
  public inFlight: QueueMessage[] = [];
  public deadLettered: Array<QueueMessage & { reason: string }> = [];

  private nextId = 1;

  /**
   * Test-setup helper: enqueue a message into the available messages array.
   */
  enqueue(body: string, attributes: Record<string, string> = {}): QueueMessage {
    const id = `msg-${this.nextId++}`;
    const message: QueueMessage = {
      id,
      body,
      attributes,
      receiveCount: 0,
      handle: id,
    };
    this.messages.push(message);
    return message;
  }

  async receive(maxMessages: number): Promise<QueueMessage[]> {
    const batch = this.messages.splice(0, maxMessages);
    const received = batch.map((msg) => ({
      ...msg,
      receiveCount: msg.receiveCount + 1,
    }));
    this.inFlight.push(...received);
    return received;
  }

  async acknowledge(message: QueueMessage): Promise<void> {
    const index = this.inFlight.findIndex((m) => m.id === message.id);
    if (index !== -1) {
      this.inFlight.splice(index, 1);
    }
    // Idempotent: no throw if not found
  }

  async reject(message: QueueMessage): Promise<void> {
    const index = this.inFlight.findIndex((m) => m.id === message.id);
    if (index !== -1) {
      const [removed] = this.inFlight.splice(index, 1);
      this.messages.push(removed);
    }
  }

  async extendVisibility(message: QueueMessage, _seconds: number): Promise<void> {
    const exists = this.inFlight.some((m) => m.id === message.id);
    if (!exists) {
      throw new Error(`Cannot extend visibility: message ${message.id} is not in flight`);
    }
    // No-op for in-memory adapter
  }

  async deadLetter(message: QueueMessage, reason: string): Promise<void> {
    const index = this.inFlight.findIndex((m) => m.id === message.id);
    if (index !== -1) {
      const [removed] = this.inFlight.splice(index, 1);
      this.deadLettered.push({ ...removed, reason });
    }
  }

  async start(): Promise<void> {
    // No-op
  }

  async stop(): Promise<void> {
    // No-op
  }
}
