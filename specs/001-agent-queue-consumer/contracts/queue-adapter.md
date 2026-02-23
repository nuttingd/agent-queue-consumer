# Contract: QueueAdapter

## Purpose

Abstracts message queue operations so the consumer is decoupled from any specific queue system (SQS, RabbitMQ, Redis, etc.).

## Interface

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

## Behavioral Contract

### receive(maxMessages)
- MUST return an array of 0 to `maxMessages` messages
- MUST return an empty array (not throw) when no messages are available
- SHOULD block up to a reasonable duration for long-polling (implementation-specific)
- MUST support cancellation via AbortSignal (passed through adapter config or constructor)
- Each returned message MUST have a unique `id`, non-empty `body`, and valid `receiveCount`
- The `handle` field MUST be populated with whatever the adapter needs for subsequent operations

### acknowledge(message)
- MUST remove the message from the queue permanently
- MUST be idempotent — acknowledging an already-acknowledged message is a no-op (no throw)
- MUST throw if the message handle is stale and the queue rejects the operation

### reject(message)
- MUST make the message immediately available for reprocessing (visibility timeout → 0)
- SHOULD NOT throw if the message is already visible

### extendVisibility(message, seconds)
- MUST extend the message's invisibility by `seconds` from now
- MUST throw if the message handle is stale (message was re-received by another consumer)
- `seconds` MUST be a positive integer

### deadLetter(message, reason)
- MUST move the message to the configured dead-letter destination
- MUST include the `reason` string in the dead-letter metadata if the queue supports it
- MUST remove the message from the source queue

### start()
- MUST initialize any required connections or resources
- MUST be safe to call multiple times (idempotent)
- MUST throw if initialization fails (e.g., invalid credentials, unreachable endpoint)

### stop()
- MUST close connections and release resources
- MUST be safe to call multiple times (idempotent)
- MUST NOT throw — swallow errors and log them

## Error Handling

- Transient errors (network timeouts, throttling) should be thrown so the consumer can retry
- Permanent errors (invalid credentials, queue not found) should be thrown with descriptive messages
- All thrown errors should be standard Error instances (or subclasses)
