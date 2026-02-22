export interface QueueMessage {
  id: string;
  body: string;
  attributes: Record<string, string>;
  receiveCount: number;
  handle: unknown; // Opaque adapter-specific handle
}
