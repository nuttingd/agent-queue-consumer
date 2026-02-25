# Contract: ResultHandler

## Purpose

Receives task results paired with correlation metadata and delivers them to the originating system. Operates entirely in deterministic code — no LLM involvement in routing.

## Interface

```typescript
interface ResultHandler {
  handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void>;
}
```

## Behavioral Contract

### handle(result, correlationMetadata)
- MUST accept both `completed` and `failed` status values in `result.status`
- MUST use `correlationMetadata` for routing decisions (not the result content)
- MUST NOT throw for transient delivery failures — handle retries internally or log and continue
- MAY throw for permanent/configuration errors (e.g., misconfigured output queue)
- MUST be safe to call concurrently from multiple tasks
- MUST NOT modify the `result` or `correlationMetadata` objects passed to it

## Built-in Implementations

### LoggingResultHandler (default when no handler configured)
- Logs the task result and correlation metadata at INFO level
- No external delivery — purely observability

### ResponseQueueResultHandler
- Publishes the task result and correlation metadata to a configured output queue
- Requires a `QueueAdapter`-compatible output queue in its constructor
- Message format: JSON object containing `{ result: TaskResult, correlationMetadata: Record<string, unknown> }`
- Uses correlation metadata fields for message attributes/headers if the queue supports them

## Error Handling

- The consumer treats `ResultHandler.handle()` errors as non-fatal to the task lifecycle — the message is still acknowledged from the source queue
- Persistent handler errors should be surfaced through logging; the consumer does not retry result delivery
