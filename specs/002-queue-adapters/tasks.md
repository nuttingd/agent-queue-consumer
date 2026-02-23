# Tasks: Additional Queue Adapters

**Input**: Design documents from `/specs/002-queue-adapters/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3, US4)
- Include exact file paths in descriptions

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Configure package.json, tsup, and install SDK devDependencies for all 4 adapters

- [x] T001 Update package.json: add `amqplib`, `@types/amqplib`, `bullmq`, `@google-cloud/pubsub`, `@azure/service-bus` as optional peer dependencies with peerDependenciesMeta, add them as devDependencies, and add subpath exports for `./rabbitmq`, `./bullmq`, `./gcp-pubsub`, `./azure-service-bus` pointing to `dist/adapters/<name>/index.{js,cjs,d.ts}`
- [x] T002 Update tsup.config.ts: add 4 new entry points — `'adapters/rabbitmq/index': 'src/adapters/rabbitmq/index.ts'`, `'adapters/bullmq/index': 'src/adapters/bullmq/index.ts'`, `'adapters/gcp-pubsub/index': 'src/adapters/gcp-pubsub/index.ts'`, `'adapters/azure-service-bus/index': 'src/adapters/azure-service-bus/index.ts'`

**Checkpoint**: `npm install` succeeds, `npm run build` compiles (with empty adapter entry points or after Phase 3+ implementation)

---

## Phase 3: User Story 1 - RabbitMQ Queue Processing (Priority: P1) 🎯 MVP

**Goal**: Developers can process tasks from RabbitMQ using a RabbitMqQueueAdapter

**Independent Test**: Configure adapter with connection URL and queue name, verify receive/acknowledge/reject/deadLetter/extendVisibility all work via mocked amqplib client

### Implementation for User Story 1

- [x] T003 [US1] Implement RabbitMqQueueAdapter and RabbitMqQueueAdapterConfig in src/adapters/rabbitmq/rabbitmq-queue-adapter.ts — use `channel.get()` loop for receive(), `channel.ack()` for acknowledge(), `channel.nack(msg, false, true)` for reject(), no-op for extendVisibility(), manual publish to DLX + ack for deadLetter(). Map receiveCount from `x-delivery-count` header (quorum) with `redelivered` boolean fallback. Accept optional `connection` in config per FR-012. Create barrel export in src/adapters/rabbitmq/index.ts re-exporting class and config interface.
- [x] T004 [P] [US1] Add unit tests for RabbitMqQueueAdapter in tests/unit/adapters/rabbitmq-queue-adapter.test.ts — mock amqplib connection/channel, test all 7 QueueAdapter methods including: receive returns empty array when channel.get returns false, receive loops up to maxMessages, acknowledge calls channel.ack with correct deliveryTag, reject calls channel.nack with requeue=true, extendVisibility is a no-op, deadLetter publishes to DLX then acks (and warns + acks when no DLX configured), start/stop are idempotent, receiveCount maps from x-delivery-count and redelivered fallback
- [x] T005 [P] [US1] Add contract test wiring in tests/contract/rabbitmq-queue-adapter.contract.test.ts — import describeQueueAdapter from testing module, configure with a RabbitMqQueueAdapter using mocked amqplib connection, provide enqueueMessage helper that simulates channel.get returning messages

**Checkpoint**: RabbitMQ adapter passes unit tests and contract test suite. `npm test` and `npm run lint` pass.

---

## Phase 4: User Story 2 - BullMQ Queue Processing (Priority: P2)

**Goal**: Developers can process tasks from Redis-backed BullMQ queues using a BullMqQueueAdapter

**Independent Test**: Configure adapter with Redis connection options and queue name, verify all QueueAdapter methods work via mocked BullMQ Worker/Job

### Implementation for User Story 2

- [x] T006 [US2] Implement BullMqQueueAdapter and BullMqQueueAdapterConfig in src/adapters/bullmq/bullmq-queue-adapter.ts — create Worker with null processor and autorun:false, use `worker.getNextJob(token)` loop for receive() storing `{job, token}` as handle, `job.moveToCompleted()` for acknowledge(), `job.moveToFailed()` for reject(), `job.extendLock(token, ms)` for extendVisibility(), enqueue to DLQ Queue + moveToFailed for deadLetter(). Map receiveCount from `job.attemptsMade`. Enforce `maxRetriesPerRequest: null` on connection. Accept optional `worker` in config per FR-012. Create barrel export in src/adapters/bullmq/index.ts.
- [x] T007 [P] [US2] Add unit tests for BullMqQueueAdapter in tests/unit/adapters/bullmq-queue-adapter.test.ts — mock BullMQ Worker and Job, test all 7 QueueAdapter methods including: receive returns empty array when getNextJob returns undefined, receive stores {job, token} in handle, acknowledge calls moveToCompleted with correct token, reject calls moveToFailed, extendVisibility calls extendLock(token, seconds*1000), deadLetter enqueues to DLQ then moves to failed (and warns + fails when no DLQ configured), start/stop lifecycle, receiveCount from attemptsMade
- [x] T008 [P] [US2] Add contract test wiring in tests/contract/bullmq-queue-adapter.contract.test.ts — import describeQueueAdapter, configure with BullMqQueueAdapter using mocked Worker, provide enqueueMessage helper

**Checkpoint**: BullMQ adapter passes unit tests and contract test suite. `npm test` and `npm run lint` pass.

---

## Phase 5: User Story 3 - GCP Pub/Sub Queue Processing (Priority: P3)

**Goal**: Developers can process tasks from Google Cloud Pub/Sub using a PubSubQueueAdapter

**Independent Test**: Configure adapter with project ID and subscription name, verify all QueueAdapter methods work via mocked v1.SubscriberClient

### Implementation for User Story 3

- [x] T009 [US3] Implement PubSubQueueAdapter and PubSubQueueAdapterConfig in src/adapters/gcp-pubsub/pubsub-queue-adapter.ts — use `v1.SubscriberClient.pull()` for receive(), `subClient.acknowledge()` for acknowledge(), `subClient.modifyAckDeadline(ackDeadlineSeconds: 0)` for reject(), `subClient.modifyAckDeadline(ackDeadlineSeconds: seconds)` for extendVisibility(), publish to DLT topic + acknowledge for deadLetter(). Store `{ackId, subscription}` as handle. Map receiveCount from `deliveryAttempt ?? 1`. Accept optional `subscriberClient` in config per FR-012. Create barrel export in src/adapters/gcp-pubsub/index.ts.
- [x] T010 [P] [US3] Add unit tests for PubSubQueueAdapter in tests/unit/adapters/pubsub-queue-adapter.test.ts — mock v1.SubscriberClient and PubSub, test all 7 QueueAdapter methods including: receive maps pull response to QueueMessage array, acknowledge calls subClient.acknowledge with correct ackId, reject calls modifyAckDeadline with 0, extendVisibility calls modifyAckDeadline with provided seconds, deadLetter publishes to DLT topic then acknowledges (and warns + acks when no DLT configured), start is no-op, stop closes clients, receiveCount defaults to 1 when deliveryAttempt unavailable
- [x] T011 [P] [US3] Add contract test wiring in tests/contract/pubsub-queue-adapter.contract.test.ts — import describeQueueAdapter, configure with PubSubQueueAdapter using mocked v1.SubscriberClient, provide enqueueMessage helper

**Checkpoint**: GCP Pub/Sub adapter passes unit tests and contract test suite. `npm test` and `npm run lint` pass.

---

## Phase 6: User Story 4 - Azure Service Bus Queue Processing (Priority: P4)

**Goal**: Developers can process tasks from Azure Service Bus using a ServiceBusQueueAdapter

**Independent Test**: Configure adapter with connection string and queue name, verify all QueueAdapter methods work via mocked ServiceBusClient/ServiceBusReceiver

### Implementation for User Story 4

- [x] T012 [US4] Implement ServiceBusQueueAdapter and ServiceBusQueueAdapterConfig in src/adapters/azure-service-bus/service-bus-queue-adapter.ts — use `receiver.receiveMessages(n, {maxWaitTimeInMs})` in PeekLock mode for receive(), `receiver.completeMessage()` for acknowledge(), `receiver.abandonMessage()` for reject(), `receiver.renewMessageLock()` for extendVisibility() (ignores seconds param), `receiver.deadLetterMessage({deadLetterReason})` for deadLetter(). Store full ServiceBusReceivedMessage as handle. Map receiveCount from `(deliveryCount ?? 0) + 1`. Accept optional `client` in config per FR-012. Create barrel export in src/adapters/azure-service-bus/index.ts.
- [x] T013 [P] [US4] Add unit tests for ServiceBusQueueAdapter in tests/unit/adapters/service-bus-queue-adapter.test.ts — mock ServiceBusClient and ServiceBusReceiver, test all 7 QueueAdapter methods including: receive maps receiveMessages response to QueueMessage array, acknowledge calls completeMessage, reject calls abandonMessage, extendVisibility calls renewMessageLock (ignoring seconds), deadLetter calls deadLetterMessage with reason, start creates receiver in peekLock mode, stop closes receiver then client (idempotent), receiveCount from deliveryCount+1
- [x] T014 [P] [US4] Add contract test wiring in tests/contract/service-bus-queue-adapter.contract.test.ts — import describeQueueAdapter, configure with ServiceBusQueueAdapter using mocked ServiceBusClient, provide enqueueMessage helper

**Checkpoint**: Azure Service Bus adapter passes unit tests and contract test suite. `npm test` and `npm run lint` pass.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Verify backward compatibility, build output, and documentation

- [x] T015 Verify all 91 existing tests still pass unchanged — run `npm test` and confirm 91+ tests pass across all 19+ test files with no modifications to existing code
- [x] T016 Verify build output and package contents — run `npm run build` and `npm pack --dry-run`, confirm all 4 new adapter dist files are present in the tarball alongside existing SQS adapter
- [x] T017 Update README.md: add a "Queue Adapters" section listing all 5 supported adapters (SQS + 4 new) with import paths, required peer dependencies, and minimal configuration examples referencing quickstart.md patterns

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **User Stories (Phase 3–6)**: All depend on Setup completion
  - User stories are fully independent of each other and can proceed in parallel
- **Polish (Phase 7)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 — RabbitMQ (P1)**: Can start after Setup — no dependencies on other stories
- **User Story 2 — BullMQ (P2)**: Can start after Setup — no dependencies on other stories
- **User Story 3 — GCP Pub/Sub (P3)**: Can start after Setup — no dependencies on other stories
- **User Story 4 — Azure Service Bus (P4)**: Can start after Setup — no dependencies on other stories

### Within Each User Story

1. Implement adapter class (T003/T006/T009/T012)
2. Unit tests and contract tests can run in parallel after adapter is implemented (marked [P])

### Parallel Opportunities

- **Cross-story**: All 4 user stories (Phases 3–6) can be implemented in parallel after Phase 1
- **Within-story**: Unit tests and contract tests for each adapter are [P] (different files)
- **Setup**: T001 must complete before T002 (T002 depends on entry points being defined)

---

## Parallel Example: All User Stories After Setup

```text
# After Phase 1 completes, launch all 4 adapters in parallel:
Phase 3: T003 → [T004, T005] (RabbitMQ)
Phase 4: T006 → [T007, T008] (BullMQ)
Phase 5: T009 → [T010, T011] (GCP Pub/Sub)
Phase 6: T012 → [T013, T014] (Azure Service Bus)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 3: RabbitMQ adapter
3. **STOP and VALIDATE**: All tests pass, build works, RabbitMQ adapter importable
4. Deploy/demo if ready

### Incremental Delivery

1. Setup → Foundation ready
2. Add RabbitMQ (P1) → Test → Ship (MVP!)
3. Add BullMQ (P2) → Test → Ship
4. Add GCP Pub/Sub (P3) → Test → Ship
5. Add Azure Service Bus (P4) → Test → Ship
6. Polish → Final validation → Ship

### Parallel Strategy

1. Complete Setup together
2. Launch all 4 adapters in parallel (identical pattern, different files)
3. Polish phase validates everything works together

---

## Notes

- [P] tasks = different files, no dependencies on incomplete tasks
- [Story] label maps task to specific user story for traceability
- Each adapter follows the identical pattern as the existing SQS adapter — reference `src/adapters/sqs/sqs-queue-adapter.ts` for structure
- All adapters use mocked SDK clients for testing (no Docker/real infrastructure needed)
- Contract tests use the existing `describeQueueAdapter` from `src/testing/contract/queue-adapter.contract-tests.ts`
- Commit after each completed adapter (implementation + tests) for clean history
