# Data Model: Agent Queue Consumer

**Date**: 2026-02-22
**Branch**: `001-agent-queue-consumer`

## Entities

### QueueMessage

Raw message as received from the queue adapter. Queue-agnostic representation.

| Field         | Type                        | Description                                                       |
|---------------|-----------------------------|-------------------------------------------------------------------|
| id            | string                      | Unique message identifier (e.g., SQS MessageId)                  |
| body          | string                      | Raw message body (JSON string)                                    |
| attributes    | Record\<string, string\>    | Queue system attributes (e.g., SentTimestamp, MessageGroupId)     |
| receiveCount  | number                      | How many times this message has been received (for retry tracking)|
| handle        | unknown                     | Opaque adapter-specific handle (e.g., SQS ReceiptHandle)         |

**Notes**: This is what the `QueueAdapter` returns. The `handle` field is opaque — only the adapter that produced it understands it. The consumer passes it back to the adapter for ack/nack/extend operations.

---

### TaskMessage

Parsed representation of a queue message, split into LLM-visible and LLM-invisible layers.

| Field             | Type                          | Description                                                            |
|-------------------|-------------------------------|------------------------------------------------------------------------|
| taskId            | string                        | Unique task identifier (extracted from message body)                   |
| prompt            | string                        | The LLM prompt — primary task instruction (LLM-visible)               |
| contextMetadata   | Record\<string, unknown\>?    | Optional additional context for the LLM (LLM-visible)                 |
| correlationMetadata | Record\<string, unknown\>     | Routing/correlation data — NEVER exposed to the LLM (LLM-invisible)   |
| systemPrompt      | string?                       | Per-message system prompt override (LLM-visible)                      |

**Trust boundary**: Only `prompt`, `contextMetadata`, and `systemPrompt` are passed to the LLM. `correlationMetadata` is held by the consumer orchestrator and forwarded only to the `ResultHandler`.

**Produced by**: `MessageHandler.parse(QueueMessage)` → `TaskMessage`

---

### TaskResult

Output from a completed or failed task, produced when the LLM calls a built-in tool.

| Field   | Type                  | Description                                                    |
|---------|-----------------------|----------------------------------------------------------------|
| taskId  | string                | The task that produced this result                             |
| status  | 'completed' \| 'failed' | Whether the LLM completed or explicitly failed the task     |
| result  | unknown?              | Result payload (present when status = 'completed')             |
| reason  | string?               | Failure reason (present when status = 'failed')                |

**Produced by**: Built-in `mark_task_completed` or `mark_task_failed` tools.

**Consumed by**: `ResultHandler.handle(TaskResult, correlationMetadata)`.

---

### ConsumerConfig

Configuration for an `AgentQueueConsumer` instance.

| Field              | Type              | Default                | Description                                                 |
|--------------------|-------------------|------------------------|-------------------------------------------------------------|
| queueAdapter       | QueueAdapter      | *(required)*           | Queue to consume from                                       |
| messageHandler     | MessageHandler?   | DefaultMessageHandler  | Transforms raw messages into TaskMessages                   |
| resultHandler      | ResultHandler?    | LoggingResultHandler   | Handles task results after completion                       |
| tools              | ToolDefinition[]? | []                     | Custom tools available to the LLM                           |
| systemPrompt       | string?           | *(none)*               | Default system prompt for all tasks                         |
| model              | string?           | 'claude-sonnet-4-5-20250514'    | Claude model ID                                  |
| concurrency        | number?           | 1                      | Max simultaneous tasks                                      |
| maxRetries         | number?           | 3                      | Max retry attempts before dead-lettering                    |
| taskTimeout        | number?           | 300000 (5 min)         | Per-task timeout in milliseconds                            |
| heartbeatInterval  | number?           | 15000 (15 sec)         | Visibility timeout heartbeat interval in milliseconds       |
| shutdownTimeout    | number?           | 30000 (30 sec)         | Max time to wait for in-progress tasks during shutdown (ms) |

---

## Interfaces

### QueueAdapter

Abstracts queue operations. Implementors provide queue-specific logic.

| Method                                          | Returns              | Description                                      |
|-------------------------------------------------|----------------------|--------------------------------------------------|
| receive(maxMessages: number)                    | Promise\<QueueMessage[]\> | Poll for messages (long-poll when possible)  |
| acknowledge(message: QueueMessage)              | Promise\<void\>      | Remove message from queue (successful processing)|
| reject(message: QueueMessage)                   | Promise\<void\>      | Release message back to queue for reprocessing   |
| extendVisibility(message: QueueMessage, seconds: number) | Promise\<void\> | Extend message visibility timeout           |
| deadLetter(message: QueueMessage, reason: string) | Promise\<void\>    | Move message to dead-letter destination          |
| start()                                         | Promise\<void\>      | Initialize adapter (connections, etc.)           |
| stop()                                          | Promise\<void\>      | Tear down adapter (close connections)            |

**Contract invariants**:
- `receive()` returns an empty array when no messages are available (no throw)
- `acknowledge()` after `acknowledge()` on the same message is a no-op (idempotent)
- `extendVisibility()` may throw if the message is no longer owned (stale handle)
- `stop()` must be safe to call multiple times

---

### MessageHandler

Transforms raw queue messages into structured TaskMessages with trust boundary separation.

| Method                          | Returns               | Description                                         |
|---------------------------------|-----------------------|-----------------------------------------------------|
| parse(message: QueueMessage)    | Promise\<TaskMessage\>| Split raw message into LLM-visible and LLM-invisible layers |

**Contract invariants**:
- Must always produce a `taskId` and `prompt` (throw on invalid messages)
- Must always produce `correlationMetadata` (empty object `{}` if none present)
- Must never include correlation metadata in `prompt`, `contextMetadata`, or `systemPrompt`

---

### ResultHandler

Receives task results paired with correlation metadata. Operates in pure code — no LLM involvement.

| Method                                                          | Returns          | Description                              |
|-----------------------------------------------------------------|------------------|------------------------------------------|
| handle(result: TaskResult, correlationMetadata: Record\<string, unknown\>) | Promise\<void\> | Deliver/route the task result |

**Contract invariants**:
- Must handle both `completed` and `failed` status values
- Must not throw for transient delivery failures (should handle its own retries internally)
- Receives correlation metadata exactly as produced by the MessageHandler

---

### ToolDefinition

A custom tool that can be registered with the consumer for LLM use.

| Field        | Type                | Description                                    |
|--------------|---------------------|------------------------------------------------|
| name         | string              | Tool name (alphanumeric, hyphens, underscores) |
| description  | string              | Description for the LLM (3+ sentences)         |
| inputSchema  | ZodType             | Zod schema defining accepted input             |
| handler      | (input) => Promise\<ToolResult\> | Async function executing the tool  |

**Follows Claude Agent SDK `tool()` pattern**. Registered tools are exposed to the LLM via an MCP server alongside the built-in tools.

---

## State Transitions

### Task Lifecycle

```
received → processing → completed
                      → failed (explicit, via LLM tool call)
                      → timed_out → retrying → processing (retry loop)
                                             → dead_lettered (max retries exceeded)
                      → errored → retrying → processing (retry loop)
                                           → dead_lettered (max retries exceeded)
```

| State         | Trigger                                   | Actions                                        |
|---------------|-------------------------------------------|------------------------------------------------|
| received      | Message polled from queue                 | Log event, start heartbeat                     |
| processing    | Task sent to LLM                          | Heartbeat active, timeout timer started        |
| completed     | LLM calls `mark_task_completed`           | Stop heartbeat, invoke result handler, ack msg |
| failed        | LLM calls `mark_task_failed`              | Stop heartbeat, invoke result handler, ack msg |
| timed_out     | Task exceeds `taskTimeout`                | Stop heartbeat, abort LLM conversation         |
| errored       | LLM SDK throws / unhandled error          | Stop heartbeat                                 |
| retrying      | timed_out/errored + retries remaining     | Reject message (visibility → 0)               |
| dead_lettered | timed_out/errored + retries exhausted     | Invoke result handler with failure, dead-letter msg |
