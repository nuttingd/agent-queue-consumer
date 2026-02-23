# Data Model: Additional Queue Adapters

**Branch**: `002-queue-adapters` | **Date**: 2026-02-22

## Existing Entities (unchanged)

### QueueMessage

The normalized message type all adapters must produce. No changes needed.

```typescript
interface QueueMessage {
  id: string;                          // Unique message identifier
  body: string;                        // Raw message body (string)
  attributes: Record<string, string>;  // Key-value metadata
  receiveCount: number;                // 1-indexed delivery attempt count
  handle: unknown;                     // Opaque adapter-specific handle
}
```

### QueueAdapter

The interface all adapters implement. No changes needed.

```typescript
interface QueueAdapter {
  receive(maxMessages: number): Promise<QueueMessage[]>;
  acknowledge(message: QueueMessage): Promise<void>;
  reject(message: QueueMessage): Promise<void>;
  extendVisibility(message: QueueMessage, seconds: number): Promise<void>;
  deadLetter(message: QueueMessage, reason: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}
```

## New Entities

### RabbitMqQueueAdapterConfig

```typescript
interface RabbitMqQueueAdapterConfig {
  url: string;                         // AMQP connection URL (amqp://user:pass@host:5672/vhost)
  queueName: string;                   // Queue to consume from
  prefetch?: number;                   // Channel prefetch count (default: 1)
  deadLetterExchange?: string;         // Exchange to publish dead-lettered messages to
  deadLetterRoutingKey?: string;       // Routing key for dead-letter exchange (default: '')
  heartbeat?: number;                  // AMQP heartbeat interval in seconds (default: 60)
  connection?: Connection;             // Pre-configured amqplib Connection for testing
}
```

**Handle type**: `amqplib.GetMessage` — the raw message object from `channel.get()`, contains `fields.deliveryTag` used for ack/nack.

**receiveCount mapping**:
- Quorum queues: `headers['x-delivery-count'] + 1` (0-indexed → 1-indexed)
- Classic queues: `redelivered ? 2 : 1` (boolean fallback)

### BullMqQueueAdapterConfig

```typescript
interface BullMqQueueAdapterConfig {
  queueName: string;                   // BullMQ queue name
  connection: ConnectionOptions;       // ioredis connection options (must include maxRetriesPerRequest: null)
  lockDuration?: number;               // Job lock duration in ms (default: 30000)
  stalledInterval?: number;            // Stalled job check interval in ms (default: 30000)
  drainDelay?: number;                 // Seconds to block waiting for next job (default: 5)
  deadLetterQueueName?: string;        // Separate BullMQ queue name for dead-lettered jobs
  worker?: Worker;                     // Pre-configured BullMQ Worker for testing
}
```

**Handle type**: `{ job: Job, token: string }` — both needed for all subsequent operations (complete, fail, extend lock).

**receiveCount mapping**: `job.attemptsMade` (0-indexed, direct mapping).

### PubSubQueueAdapterConfig

```typescript
interface PubSubQueueAdapterConfig {
  projectId: string;                   // GCP project ID
  subscriptionName: string;            // Pub/Sub subscription name
  deadLetterTopicName?: string;        // Topic to publish dead-lettered messages to
  subscriberClient?: SubscriberClient; // Pre-configured v1.SubscriberClient for testing
}
```

**Handle type**: `{ ackId: string, subscription: string }` — both needed for ack/nack/modifyAckDeadline.

**receiveCount mapping**: `deliveryAttempt ?? 1` (only populated when subscription has dead-letter policy).

### ServiceBusQueueAdapterConfig

```typescript
interface ServiceBusQueueAdapterConfig {
  connectionString: string;            // Azure Service Bus connection string
  queueName: string;                   // Queue name
  maxWaitTimeInMs?: number;            // Max wait for first message per batch (default: 20000)
  client?: ServiceBusClient;           // Pre-configured client for testing
}
```

**Handle type**: `ServiceBusReceivedMessage` — the full SDK message object, required for all settlement operations.

**receiveCount mapping**: `(deliveryCount ?? 0) + 1` (0-indexed → 1-indexed).

## Adapter Capability Matrix

| Capability | SQS | RabbitMQ | BullMQ | GCP Pub/Sub | Azure Service Bus |
|---|---|---|---|---|---|
| `receive()` mechanism | `ReceiveMessage` | `channel.get()` loop | `worker.getNextJob()` loop | `v1.pull()` | `receiver.receiveMessages()` |
| Batch size cap | 10 | 1 per call | 1 per call | API-defined | 256 |
| `receiveCount` source | `ApproximateReceiveCount` | `x-delivery-count` / `redelivered` | `attemptsMade` | `deliveryAttempt` | `deliveryCount + 1` |
| `extendVisibility` | `ChangeMessageVisibility` | No-op | `extendLock(token, ms)` | `modifyAckDeadline(s)` | `renewMessageLock()` (fixed duration) |
| Dead-letter | Manual send to DLQ URL + delete | Manual publish to DLX + ack | Manual enqueue to DLQ + moveToFailed | Manual publish to DLT + ack | Native `deadLetterMessage()` |
| Connection lifecycle | Stateless (HTTP) | Connection + Channel (TCP) | Worker + Queue (Redis) | gRPC (lazy connect) | AMQP 1.0 (TCP) |
