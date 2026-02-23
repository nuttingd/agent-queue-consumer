# Contract: Queue Adapter Implementations

**Branch**: `002-queue-adapters` | **Date**: 2026-02-22

## Overview

Each new adapter implements the existing `QueueAdapter` interface without modifications. This contract defines the behavioral expectations specific to each adapter's mapping of its queue system's semantics to the interface.

## Shared Contract (all adapters)

Every adapter MUST:

1. **Pass the existing QueueAdapter contract test suite** (9 tests in `src/testing/contract/queue-adapter.contract-tests.ts`)
2. **Implement idempotent `start()` and `stop()`** — calling either multiple times must not throw
3. **Accept an optional pre-configured client** in config for testability
4. **Map native messages to `QueueMessage`** with 1-indexed `receiveCount`
5. **Handle missing dead-letter config gracefully** — remove from source queue, log warning
6. **Surface errors as rejected promises** — never throw synchronously, never emit unhandled errors

## Subpath Export Contract

Each adapter is published under a dedicated subpath:

| Adapter | Import path | Entry point |
|---|---|---|
| RabbitMQ | `@nuttingd/agent-queue-consumer/rabbitmq` | `src/adapters/rabbitmq/index.ts` |
| BullMQ | `@nuttingd/agent-queue-consumer/bullmq` | `src/adapters/bullmq/index.ts` |
| GCP Pub/Sub | `@nuttingd/agent-queue-consumer/gcp-pubsub` | `src/adapters/gcp-pubsub/index.ts` |
| Azure Service Bus | `@nuttingd/agent-queue-consumer/azure-service-bus` | `src/adapters/azure-service-bus/index.ts` |

Each subpath export MUST:
- Export the adapter class and its config interface
- Not import from other adapter subpaths
- Not cause import errors when its peer dependency is not installed

## Per-Adapter Behavioral Contract

### RabbitMQ (`amqplib`)

| Method | Behavior |
|---|---|
| `start()` | Connect via `amqp.connect()`, create channel |
| `stop()` | Close channel, close connection (catch errors) |
| `receive(n)` | Loop `channel.get()` up to `n` times; return early on `false` |
| `acknowledge(msg)` | `channel.ack(rawMsg)` |
| `reject(msg)` | `channel.nack(rawMsg, false, true)` (requeue=true) |
| `extendVisibility(msg, s)` | No-op (RabbitMQ has no visibility timeout) |
| `deadLetter(msg, reason)` | Publish to DLX with reason payload, then `channel.ack(rawMsg)` |

### BullMQ (`bullmq`)

| Method | Behavior |
|---|---|
| `start()` | `await worker.waitUntilReady()` |
| `stop()` | `await worker.close()`, `await queue.close()` |
| `receive(n)` | Loop `worker.getNextJob(token)` up to `n` times; return early on `undefined` |
| `acknowledge(msg)` | `job.moveToCompleted(returnValue, token, false)` |
| `reject(msg)` | `job.moveToFailed(error, token, false)` |
| `extendVisibility(msg, s)` | `job.extendLock(token, s * 1000)` |
| `deadLetter(msg, reason)` | Enqueue to DLQ Queue, then `job.moveToFailed(error, token, false)` |

### GCP Pub/Sub (`@google-cloud/pubsub`)

| Method | Behavior |
|---|---|
| `start()` | No-op (v1.SubscriberClient lazily connects) |
| `stop()` | `await subClient.close()`, optionally `await pubsub.close()` |
| `receive(n)` | `subClient.pull({ subscription, maxMessages: n })` |
| `acknowledge(msg)` | `subClient.acknowledge({ subscription, ackIds })` |
| `reject(msg)` | `subClient.modifyAckDeadline({ subscription, ackIds, ackDeadlineSeconds: 0 })` |
| `extendVisibility(msg, s)` | `subClient.modifyAckDeadline({ subscription, ackIds, ackDeadlineSeconds: s })` |
| `deadLetter(msg, reason)` | Publish to DLT topic with reason payload, then acknowledge |

### Azure Service Bus (`@azure/service-bus`)

| Method | Behavior |
|---|---|
| `start()` | Create client and receiver (PeekLock mode) |
| `stop()` | `await receiver.close()`, `await client.close()` |
| `receive(n)` | `receiver.receiveMessages(n, { maxWaitTimeInMs })` |
| `acknowledge(msg)` | `receiver.completeMessage(sbMessage)` |
| `reject(msg)` | `receiver.abandonMessage(sbMessage)` |
| `extendVisibility(msg, s)` | `receiver.renewMessageLock(sbMessage)` (ignores `s`) |
| `deadLetter(msg, reason)` | `receiver.deadLetterMessage(sbMessage, { deadLetterReason })` |

## Peer Dependency Contract

Each adapter's SDK is declared as an optional peer dependency:

```json
{
  "peerDependencies": {
    "amqplib": "^0.10.0",
    "@types/amqplib": "^0.10.0",
    "bullmq": "^5.0.0",
    "@google-cloud/pubsub": "^4.0.0",
    "@azure/service-bus": "^7.9.0"
  },
  "peerDependenciesMeta": {
    "amqplib": { "optional": true },
    "@types/amqplib": { "optional": true },
    "bullmq": { "optional": true },
    "@google-cloud/pubsub": { "optional": true },
    "@azure/service-bus": { "optional": true }
  }
}
```
