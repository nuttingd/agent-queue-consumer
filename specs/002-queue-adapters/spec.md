# Feature Specification: Additional Queue Adapters

**Feature Branch**: `002-queue-adapters`
**Created**: 2026-02-22
**Status**: Draft
**Input**: User description: "let's add support for a handful of other common queues (we already have a reference implementation for SQS)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - RabbitMQ Queue Processing (Priority: P1)

A developer building a service that uses RabbitMQ wants to use the agent-queue-consumer package to process tasks from a RabbitMQ queue without writing a custom adapter. They install the package, import the RabbitMQ adapter, provide a connection URL and queue name, and the consumer begins polling and processing messages.

**Why this priority**: RabbitMQ is the most widely used open-source message broker and the most common self-hosted alternative to cloud-managed queues. Supporting it maximizes the package's reach across teams that don't use AWS.

**Independent Test**: Can be fully tested by configuring a RabbitMQ adapter with a connection URL and queue name, publishing a test message, and verifying the consumer processes it and acknowledges it. Delivers value as a standalone queue backend.

**Acceptance Scenarios**:

1. **Given** a running RabbitMQ instance, **When** the developer configures a RabbitMQ adapter with connection URL, queue name, and optional prefetch count, **Then** the consumer receives and processes messages from that queue.
2. **Given** a message is successfully processed, **When** the consumer acknowledges it, **Then** the message is removed from the RabbitMQ queue.
3. **Given** a message processing fails and is eligible for retry, **When** the consumer rejects it, **Then** the message is requeued for redelivery.
4. **Given** a message has exhausted retries, **When** the consumer dead-letters it, **Then** the message is published to a configurable dead-letter exchange/queue with the failure reason.
5. **Given** the consumer is processing a long-running task, **When** a visibility extension is requested, **Then** the adapter treats it as a no-op with a logged warning (RabbitMQ does not natively support per-message timeout extension).

---

### User Story 2 - Redis (BullMQ) Queue Processing (Priority: P2)

A developer using Redis-backed job queues (via BullMQ) wants to use the agent-queue-consumer to process tasks. They import the BullMQ adapter, provide a Redis connection and queue name, and the consumer processes jobs from the queue.

**Why this priority**: Redis-backed queues (especially BullMQ) are extremely popular in the Node.js ecosystem for background job processing. Many teams already have Redis infrastructure and BullMQ workflows.

**Independent Test**: Can be fully tested by configuring a BullMQ adapter with a Redis connection and queue name, adding a job to the queue, and verifying the consumer picks it up, processes it, and reports the result.

**Acceptance Scenarios**:

1. **Given** a Redis instance with a BullMQ queue, **When** the developer configures a BullMQ adapter with Redis connection options and queue name, **Then** the consumer receives and processes jobs from that queue.
2. **Given** a job is successfully processed, **When** the consumer acknowledges it, **Then** the job is marked as completed in BullMQ.
3. **Given** a job fails and is eligible for retry, **When** the consumer rejects it, **Then** the job is moved back to the wait state for redelivery.
4. **Given** a job has exhausted retries, **When** the consumer dead-letters it, **Then** the job is moved to the failed state with the failure reason.
5. **Given** a long-running job, **When** a visibility extension is requested, **Then** the adapter extends the job's lock duration to prevent BullMQ from stalling it.

---

### User Story 3 - Google Cloud Pub/Sub Queue Processing (Priority: P3)

A developer building on Google Cloud wants to process tasks from a Pub/Sub subscription using the agent-queue-consumer. They import the GCP Pub/Sub adapter, provide project ID and subscription name, and the consumer processes messages.

**Why this priority**: Google Cloud Pub/Sub is the primary managed queue service for GCP users. Supporting it alongside SQS covers the two largest cloud providers (AWS + GCP).

**Independent Test**: Can be fully tested by configuring a Pub/Sub adapter with project ID and subscription name, publishing a test message to the topic, and verifying the consumer receives and processes it.

**Acceptance Scenarios**:

1. **Given** a GCP Pub/Sub subscription, **When** the developer configures a Pub/Sub adapter with project ID, subscription name, and optional max messages, **Then** the consumer receives and processes messages from that subscription.
2. **Given** a message is successfully processed, **When** the consumer acknowledges it, **Then** the message acknowledgement is sent to Pub/Sub.
3. **Given** a message fails and is eligible for retry, **When** the consumer rejects it, **Then** the acknowledgement deadline is allowed to expire (or nack is sent) so Pub/Sub redelivers the message.
4. **Given** a message has exhausted retries, **When** the consumer dead-letters it, **Then** the message is published to a configurable dead-letter topic with the failure reason and acknowledged from the source subscription.
5. **Given** a long-running task, **When** a visibility extension is requested, **Then** the adapter extends the message's acknowledgement deadline.

---

### User Story 4 - Azure Service Bus Queue Processing (Priority: P4)

A developer on Azure wants to process tasks from an Azure Service Bus queue. They import the Azure adapter, provide a connection string and queue name, and the consumer processes messages.

**Why this priority**: Azure Service Bus completes coverage of the three major cloud providers. Lower priority because AWS and GCP cover most cloud deployments.

**Independent Test**: Can be fully tested by configuring an Azure Service Bus adapter with connection string and queue name, sending a test message, and verifying the consumer processes it.

**Acceptance Scenarios**:

1. **Given** an Azure Service Bus queue, **When** the developer configures an adapter with connection string and queue name, **Then** the consumer receives and processes messages from that queue.
2. **Given** a message is successfully processed, **When** the consumer acknowledges it, **Then** the message is completed (removed) in Service Bus.
3. **Given** a message fails and is eligible for retry, **When** the consumer rejects it, **Then** the message is abandoned so Service Bus makes it available again.
4. **Given** a message has exhausted retries, **When** the consumer dead-letters it, **Then** the message is moved to the Service Bus dead-letter sub-queue with the failure reason.
5. **Given** a long-running task, **When** a visibility extension is requested, **Then** the adapter renews the message lock.

---

### Edge Cases

- What happens when the queue connection drops mid-processing? Each adapter must surface connection errors to the consumer as rejected promises without crashing; the consumer's existing retry/polling loop handles reconnection.
- What happens when `deadLetter` is called but no dead-letter destination is configured? The adapter must still remove the message from the source queue and log a warning that the dead-letter payload was discarded.
- What happens when a queue-specific feature (e.g., visibility extension) is not natively supported? The adapter must implement a reasonable fallback (no-op with warning) rather than throwing.
- What happens when `stop()` is called while messages are still being received? The adapter must cancel any in-progress receive operations and clean up connections gracefully.
- What happens when `receive()` returns messages in a format that doesn't include a receive count? The adapter must provide a best-effort count (defaulting to 1 if unavailable).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The package MUST provide a RabbitMQ adapter that implements the QueueAdapter interface using the `amqplib` library as an optional peer dependency.
- **FR-002**: The package MUST provide a BullMQ adapter that implements the QueueAdapter interface using the `bullmq` library as an optional peer dependency.
- **FR-003**: The package MUST provide a Google Cloud Pub/Sub adapter that implements the QueueAdapter interface using the `@google-cloud/pubsub` library as an optional peer dependency.
- **FR-004**: The package MUST provide an Azure Service Bus adapter that implements the QueueAdapter interface using the `@azure/service-bus` library as an optional peer dependency.
- **FR-005**: Each adapter MUST be importable via a dedicated subpath export (e.g., `@nuttingd/agent-queue-consumer/rabbitmq`, `/bullmq`, `/gcp-pubsub`, `/azure-service-bus`).
- **FR-006**: Each adapter MUST map its queue system's native message format to the package's QueueMessage interface (id, body, attributes, receiveCount, handle).
- **FR-007**: Each adapter MUST implement `acknowledge()` to permanently remove/complete a message from the queue.
- **FR-008**: Each adapter MUST implement `reject()` to make a message available for redelivery.
- **FR-009**: Each adapter MUST implement `deadLetter()` to move a message to a dead-letter destination (if configured) and remove it from the source queue.
- **FR-010**: Each adapter MUST implement `extendVisibility()` using the queue's native mechanism, or as a no-op with a logged warning if unsupported.
- **FR-011**: Each adapter MUST implement idempotent `start()` and `stop()` lifecycle methods.
- **FR-012**: Each adapter MUST accept an optional pre-configured client instance in its config to support testing and custom configurations.
- **FR-013**: Each adapter MUST pass the existing reusable QueueAdapter contract test suite exported from `@nuttingd/agent-queue-consumer/testing`.
- **FR-014**: Each adapter's SDK dependency MUST be declared as an optional peer dependency so consumers only install what they need.
- **FR-015**: Each adapter MUST handle connection errors gracefully, surfacing them as rejected promises rather than unhandled exceptions or crashes.

### Key Entities

- **QueueAdapter**: The existing interface each new adapter must implement — `receive`, `acknowledge`, `reject`, `extendVisibility`, `deadLetter`, `start`, `stop`.
- **QueueMessage**: The normalized message type — `id`, `body`, `attributes`, `receiveCount`, `handle` (opaque, adapter-specific).
- **Adapter Config**: Each adapter defines its own typed configuration (connection details, queue identifiers, tuning parameters, optional pre-configured client).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All four adapters pass 100% of the existing QueueAdapter contract test suite (9 contract tests each).
- **SC-002**: Each adapter is independently importable via its subpath export without pulling in other adapters' dependencies.
- **SC-003**: Installing the package with only one adapter's peer dependency does not produce missing-dependency errors for the other adapters.
- **SC-004**: Each adapter can process at least 10 messages end-to-end in an integration test (receive, process, acknowledge/reject/dead-letter cycle).
- **SC-005**: Existing SQS adapter and all 91 existing tests continue to pass with no modifications.

## Assumptions

- All four queue systems are well-established with stable Node.js SDKs (`amqplib`, `bullmq`, `@google-cloud/pubsub`, `@azure/service-bus`).
- Each adapter follows the same patterns as the existing SQS adapter: constructor takes a typed config, SDK client is created internally or injected, and all QueueAdapter methods are implemented.
- The existing QueueAdapter contract test suite is sufficient for validating new adapters — no interface changes are needed.
- Dead-letter support requires the user to configure a destination (exchange, topic, sub-queue); if unconfigured, the adapter removes the message and logs a warning.
- BullMQ's Worker-based consumption model will be adapted to fit the pull-based `receive()` interface by using BullMQ's `getNextJob()` or equivalent polling mechanism.

## Scope Boundaries

**In scope**:
- Four new QueueAdapter implementations (RabbitMQ, BullMQ, GCP Pub/Sub, Azure Service Bus)
- Subpath exports for each adapter
- Optional peer dependency declarations
- Contract tests for each adapter
- Unit tests for each adapter

**Out of scope**:
- Changes to the QueueAdapter interface
- Changes to the existing SQS adapter
- Queue provisioning, creation, or management (adapters assume queues already exist)
- Authentication/credential management beyond what the underlying SDKs provide
- Message serialization/deserialization beyond the existing raw body string
