# Research: Additional Queue Adapters

**Branch**: `002-queue-adapters` | **Date**: 2026-02-22

## Decision 1: RabbitMQ — Pull-based receive via `channel.get()`

**Decision**: Use `channel.get(queue, { noAck: false })` in a loop up to `maxMessages`.

**Rationale**: `channel.get()` maps AMQP `basic.get` — a synchronous pull that returns one message or `false` if empty. This mirrors the SQS adapter's polling model exactly. The alternative (`channel.consume()` with internal buffer) adds complexity (backpressure management, prefetch tuning) for throughput we don't need in a controlled polling loop.

**Alternatives considered**:
- `channel.consume()` + buffer: Better throughput but requires managing an internal message buffer, prefetch limits, and async drain semantics. Overkill for the consumer's polling pattern.

## Decision 2: RabbitMQ — receiveCount mapping

**Decision**: Use `x-delivery-count` header (quorum queues, 0-indexed) + 1. Fallback: `redelivered` boolean → `1` or `2`.

**Rationale**: Quorum queues provide accurate delivery counts via `msg.properties.headers['x-delivery-count']`. Classic queues only expose a `redelivered` boolean (no count). The adapter uses quorum count when available, falls back to `redelivered ? 2 : 1` for classic queues. This matches the spec's edge case: "best-effort count, defaulting to 1 if unavailable."

**Alternatives considered**:
- Require quorum queues only: Too restrictive for users with existing classic queue infrastructure.
- Track count in message headers manually: Would require republishing on reject, breaking standard AMQP semantics.

## Decision 3: RabbitMQ — extendVisibility is a no-op

**Decision**: `extendVisibility()` is a no-op. RabbitMQ has no per-message visibility timeout.

**Rationale**: RabbitMQ messages remain unacknowledged until ack/nack or connection drop. There is no timeout to extend. The `VisibilityHeartbeat` will call this method periodically; the no-op is safe.

## Decision 4: RabbitMQ — Dead-letter via manual publish + ack

**Decision**: Manually publish to a configurable dead-letter exchange (with structured reason payload), then ack the original message.

**Rationale**: Mirrors the SQS adapter's pattern (send to DLQ URL, then delete original). Gives control over the DLT message format (includes `reason`, `messageId`, `originalBody`). Native DLX via `nack(requeue=false)` is simpler but doesn't support attaching a reason string to the dead-letter payload.

**Alternatives considered**:
- Native DLX via `nack(msg, false, false)`: Simpler but no control over DLT message format — can't include the `reason` field the interface requires.

## Decision 5: BullMQ — Pull-based receive via `Worker.getNextJob(token)`

**Decision**: Create a Worker with `null` processor and `autorun: false`, use `getNextJob(token)` in a loop.

**Rationale**: BullMQ's official pull-based API. Each call atomically claims one job with a unique lock token. The token is required for all subsequent operations (complete, fail, extend lock). Store `{ job, token }` as the opaque `handle`.

**Alternatives considered**:
- `Queue.getJobs()`: Read-only inspection — does not claim jobs or acquire locks. Not suitable for consumption.
- Worker with processor callback: Push-based, doesn't fit the `receive()` interface.

## Decision 6: BullMQ — receiveCount from `job.attemptsMade`

**Decision**: Map `job.attemptsMade` directly to `receiveCount`.

**Rationale**: BullMQ tracks attempt count natively. `attemptsMade` starts at 0 and increments on each retry. Direct mapping.

## Decision 7: BullMQ — Dead-letter via manual enqueue to DLQ + moveToFailed

**Decision**: Publish to a separate BullMQ `Queue` (DLQ) with failure metadata, then call `job.moveToFailed()` on the original.

**Rationale**: BullMQ has no native DLQ routing. Failed jobs stay in a `failed` Redis set. Manual routing to a separate Queue matches the SQS adapter pattern and gives control over the DLT payload format.

## Decision 8: BullMQ — extendVisibility via `job.extendLock(token, ms)`

**Decision**: Use `job.extendLock(token, seconds * 1000)`.

**Rationale**: BullMQ supports per-job lock extension natively. The token from `getNextJob()` must match. Without extension, jobs exceeding `lockDuration` are marked stalled and retried.

## Decision 9: BullMQ — Worker connection requires `maxRetriesPerRequest: null`

**Decision**: Document and enforce `maxRetriesPerRequest: null` on the ioredis connection used by the Worker.

**Rationale**: Without this, ioredis throws after 20 retries when Redis is temporarily unavailable, killing the consumer. BullMQ documentation explicitly requires this for Workers.

## Decision 10: GCP Pub/Sub — Pull-based receive via `v1.SubscriberClient.pull()`

**Decision**: Use the low-level `v1.SubscriberClient.pull({ subscription, maxMessages })` API.

**Rationale**: The high-level `Subscription` class is streaming-only (event-driven via `.on('message', cb)`). The `v1.SubscriberClient.pull()` is a synchronous pull that maps directly to `receive(maxMessages)`. Returns immediately with available messages (may be fewer than requested).

**Alternatives considered**:
- `subscription.on('message', cb)` + buffer: Streaming pull requires wrapping in a buffer layer. More complex, no benefit for our polling model.

## Decision 11: GCP Pub/Sub — receiveCount from `deliveryAttempt`

**Decision**: Map `msg.deliveryAttempt ?? 1` to `receiveCount`.

**Rationale**: `deliveryAttempt` is only populated when a dead-letter policy is configured on the subscription. Without it, the field is 0 or undefined. Default to 1 (first delivery) when unavailable.

## Decision 12: GCP Pub/Sub — Ack deadline extension via `modifyAckDeadline()`

**Decision**: Use `subClient.modifyAckDeadline({ subscription, ackIds, ackDeadlineSeconds: seconds })`.

**Rationale**: Direct API for extending the ack deadline. Maximum 600 seconds per extension. Setting to 0 is equivalent to nack (used for `reject()`).

## Decision 13: GCP Pub/Sub — Dead-letter via manual publish to DLT topic + ack

**Decision**: Publish to a configurable dead-letter topic name with structured payload, then acknowledge the original message.

**Rationale**: Mirrors SQS adapter pattern. Native Pub/Sub dead-letter policies are configured at subscription creation time (not adapter responsibility) and don't support custom reason payloads.

## Decision 14: Azure Service Bus — Batch receive via `receiver.receiveMessages()`

**Decision**: Use `receiver.receiveMessages(maxMessages, { maxWaitTimeInMs })` with PeekLock mode.

**Rationale**: Direct batch pull API. Returns up to `maxMessages` (cap: 256). Maps cleanly to the `receive()` interface. PeekLock mode is required for the ack/reject/dead-letter pattern.

## Decision 15: Azure Service Bus — receiveCount from `deliveryCount + 1`

**Decision**: Map `(msg.deliveryCount ?? 0) + 1` to `receiveCount`.

**Rationale**: Service Bus `deliveryCount` is 0-indexed (0 on first delivery). Add 1 for parity with SQS's 1-indexed `ApproximateReceiveCount`.

## Decision 16: Azure Service Bus — Native dead-letter sub-queue

**Decision**: Use `receiver.deadLetterMessage(sbMessage, { deadLetterReason, deadLetterErrorDescription })`.

**Rationale**: Service Bus has built-in dead-letter sub-queues on every queue. Single atomic call moves the message and attaches the reason. No manual send-then-delete needed (simpler than SQS pattern).

## Decision 17: Azure Service Bus — Lock renewal ignores `seconds` parameter

**Decision**: Use `receiver.renewMessageLock(sbMessage)`. The `seconds` parameter from `extendVisibility()` is ignored.

**Rationale**: `renewMessageLock` always renews by the queue's configured lock duration (30s–5min). There is no API to specify a custom duration. The `VisibilityHeartbeat` still works correctly — it just always extends by the queue's lock duration.

## Decision 18: Testing strategy — Mocked SDK unit tests + contract tests

**Decision**: Test each adapter with mocked/stubbed SDK clients (injected via config per FR-012) and the existing QueueAdapter contract test suite.

**Rationale**: The existing SQS adapter has no Docker-based tests. Contract tests run against `InMemoryQueueAdapter`. For the new adapters, unit tests will mock the SDK client methods and contract tests will validate the interface compliance. No Docker/testcontainers required in CI.

**Alternatives considered**:
- Docker-based integration tests: Would require RabbitMQ, Redis, GCP emulator, and Azure emulator containers in CI. Heavy infrastructure overhead for adapter code that is primarily SDK-call mapping.
