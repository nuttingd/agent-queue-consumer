# Feature Specification: Agent Queue Consumer

**Feature Branch**: `001-agent-queue-consumer`
**Created**: 2026-02-22
**Status**: Draft
**Input**: User description: "Generic pluggable agent queue consumer service that reads messages from a queue, processes tasks via LLM with pluggable tools, and marks tasks completed"

## Clarifications

### Session 2026-02-22

- Q: Where do task completion results go and how does the originating system learn a task completed? → A: Pluggable result handler with a built-in response-queue handler provided as a convenience option (Option D). Critically, task messages carry "correlation metadata" that is never exposed to the LLM — result routing and delivery is handled entirely by deterministic code using this metadata, ensuring no data leaks across context boundaries and no reliance on LLM-generated routing decisions.
- Q: Should the LLM have a way to explicitly signal it cannot complete a task? → A: Yes. A separate "mark task failed" built-in tool allows the LLM to fail fast with a structured reason, triggering the result handler with failure status and avoiding wasteful timeouts.
- Q: Should the consumer auto-extend message visibility timeout during long-running tasks? → A: Yes. The consumer automatically heartbeats the visibility timeout at regular intervals while a task is in progress, preventing duplicate processing without requiring developers to manually tune queue timeout values.
- Q: Should each task get a fully isolated LLM conversation? → A: Yes, fully isolated. Each task starts a fresh conversation with no shared state. The only common element across tasks is the system prompt configured at the consumer level (or overridden per-message by the message handler). No conversation history, tool results, or context carries over between tasks.
- Q: What testing philosophy should the package follow? → A: Unit + integration + contract tests. Unit tests for each component in isolation, integration tests using test doubles for the full message-to-result loop, and contract tests that validate pluggable interfaces (queue adapter, message handler, result handler, custom tools) behave correctly when implemented by consumers.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Basic Queue Consumption and Task Processing (Priority: P1)

As a developer using this package, I configure a consumer with a queue source and a set of tools, then start it. The consumer continuously polls the queue for messages. When a message arrives containing a task prompt, the consumer passes it to the LLM along with the registered tools. The LLM processes the task and calls either the built-in "mark task completed" or "mark task failed" tool when finished. The message is then removed from the queue and the result (success or failure) is passed to the configured result handler.

**Why this priority**: This is the core value proposition - without basic queue-to-LLM-to-completion flow, nothing else matters. It proves the fundamental loop works end to end.

**Independent Test**: Can be fully tested by starting a consumer with a mock queue containing a simple task, verifying the LLM receives the prompt, calls the completion tool, and the message is removed from the queue.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a queue source and no custom tools, **When** a message with a valid task prompt arrives in the queue, **Then** the consumer reads the message, sends the prompt to the LLM with the built-in completion tool, and removes the message from the queue after the LLM marks the task completed.
2. **Given** a consumer is running and the queue is empty, **When** a new message is published to the queue, **Then** the consumer picks up the message within the configured polling interval and begins processing it.
3. **Given** a consumer has started processing a task, **When** the LLM calls the "mark task completed" tool with a result, **Then** the consumer passes the result along with the message's correlation metadata to the configured result handler, and removes the message from the queue.
4. **Given** a consumer has started processing a task, **When** the LLM determines the task cannot be completed and calls the "mark task failed" tool with a failure reason, **Then** the consumer passes the failure result and correlation metadata to the result handler, removes the message from the queue, and does not retry.

---

### User Story 2 - Task Result Reporting with Correlation Metadata (Priority: P2)

As a developer, I configure a result handler that determines what happens with completed task results. The consumer provides a pluggable result handler interface and includes a built-in response-queue handler as a convenience. Each task message carries correlation metadata (e.g., correlation IDs, callback destinations, originating system identifiers) that is never exposed to the LLM. When a task completes, the consumer passes the LLM's result together with the correlation metadata to the result handler, which uses pure code logic to route and deliver the result. This ensures result routing is deterministic and cannot be influenced by LLM hallucination.

**Why this priority**: Without result reporting, the originating system has no way to know a task completed or to receive its output. The correlation metadata separation is a core trust boundary that ensures data isolation between the LLM context and the routing layer.

**Independent Test**: Can be fully tested by sending a task message with correlation metadata (e.g., a correlation ID and callback destination), verifying the LLM never receives the correlation metadata in its context, and verifying the result handler receives both the task result and the correlation metadata after completion.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a custom result handler and a task message containing correlation metadata, **When** the LLM completes the task, **Then** the result handler receives the LLM's result payload and the full correlation metadata, and the correlation metadata was never included in any LLM prompt or tool context.
2. **Given** a consumer configured with the built-in response-queue result handler, **When** a task completes, **Then** the result is published to the configured output queue with the correlation metadata attached for downstream correlation.
3. **Given** a task message with correlation metadata containing a correlation ID, **When** the LLM processes the task and its tools, **Then** the correlation ID is not present in any data the LLM can access (prompts, tool inputs, tool outputs, system instructions).
4. **Given** a consumer with no result handler configured, **When** a task completes, **Then** the result is logged with the correlation metadata for observability but no external delivery occurs.

---

### User Story 3 - Pluggable Custom Tools (Priority: P3)

As a developer building a domain-specific consumer, I register custom tools that the LLM can use during task processing. These tools give the LLM the ability to perform domain-specific actions (e.g., query a database, call an external service, transform data). The LLM decides which tools to call based on the task prompt, and the custom tool implementations execute the requested actions and return results to the LLM.

**Why this priority**: Pluggable tools are what make this a reusable template rather than a one-off solution. Without them, each consumer would be limited to what the LLM can do on its own.

**Independent Test**: Can be fully tested by registering a custom tool (e.g., a simple calculator), sending a task that requires using it, and verifying the LLM calls the tool and incorporates the result into its task processing.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a custom tool that performs a specific action, **When** a task arrives that requires that action, **Then** the LLM calls the custom tool, receives the result, and uses it to complete the task.
2. **Given** a consumer configured with multiple custom tools, **When** a task arrives that requires chaining multiple tool calls, **Then** the LLM calls the appropriate tools in sequence and completes the task using their combined results.
3. **Given** a consumer configured with a custom tool, **When** a task arrives that does not require that tool, **Then** the LLM completes the task without calling the custom tool.

---

### User Story 4 - Pluggable Message Processing (Priority: P4)

As a developer, I can customize how messages are interpreted before being sent to the LLM. This allows me to plug in logic that extracts or transforms the prompt from the raw queue message, attach contextual information, or configure LLM behavior (such as system instructions) on a per-message basis. This makes the consumer adaptable to different message formats and task types.

**Why this priority**: Different consumers will have different message formats and preprocessing needs. This extensibility point is what makes it a true template rather than a rigid framework.

**Independent Test**: Can be fully tested by providing a custom message handler that transforms a raw message into a specific prompt format, sending a message, and verifying the LLM receives the transformed prompt.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a custom message handler, **When** a message arrives, **Then** the handler transforms the raw message into the prompt and context that the LLM receives.
2. **Given** a consumer with a default message handler, **When** a message arrives with a standard format, **Then** the consumer extracts the prompt directly from the message body and sends it to the LLM.
3. **Given** a consumer with a custom message handler that adds system instructions, **When** a message arrives, **Then** the LLM receives both the task prompt and the custom system instructions.

---

### User Story 5 - Error Handling and Retry (Priority: P5)

As a developer, I need the consumer to handle failures gracefully. If the LLM fails to process a task (due to errors, timeouts, or inability to complete), the message should be retried up to a configurable limit. After exhausting retries, the message should be moved to a dead-letter destination so it can be investigated without blocking other tasks.

**Why this priority**: Production reliability requires robust error handling. Without it, a single bad message could stall the entire queue or silently lose tasks.

**Independent Test**: Can be fully tested by sending a message that causes a processing failure, verifying the consumer retries the configured number of times, and then verifying the message ends up in the dead-letter destination.

**Acceptance Scenarios**:

1. **Given** a consumer processing a task, **When** the LLM encounters an error, **Then** the consumer retries processing the message up to the configured maximum retry count.
2. **Given** a message that has been retried the maximum number of times, **When** the next attempt also fails, **Then** the consumer moves the message to the dead-letter destination and proceeds to the next message.
3. **Given** a consumer processing a task, **When** the LLM exceeds the configured timeout, **Then** the consumer treats it as a failure and applies the retry logic.

---

### User Story 6 - Configurable Concurrency (Priority: P6)

As a developer, I can configure how many tasks the consumer processes simultaneously. This allows me to tune throughput based on the nature of the tasks and available resources. The consumer processes up to the configured concurrency limit and only picks up new messages when a slot becomes available.

**Why this priority**: Concurrency control is important for production use but the consumer is fully functional (albeit slower) processing one message at a time.

**Independent Test**: Can be fully tested by setting concurrency to 3, publishing 5 messages, and verifying that 3 are processed simultaneously while the remaining 2 wait until slots free up.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a concurrency limit of N, **When** N+1 messages are available in the queue, **Then** the consumer processes N messages simultaneously and queues the remaining message until a slot opens.
2. **Given** a consumer configured with a concurrency limit of 1 (default), **When** multiple messages are available, **Then** the consumer processes them one at a time in order.

---

### Edge Cases

- What happens when a message has an invalid or empty prompt? The consumer should log the error and move the message to the dead-letter destination without retrying.
- What happens when the queue connection is lost during processing? The consumer should attempt to reconnect and any in-flight messages that were not acknowledged should become available for reprocessing per the queue's visibility timeout behavior.
- What happens when a custom tool throws an unexpected error during LLM processing? The error should be surfaced to the LLM as a tool error response so it can decide how to proceed (retry the tool, try a different approach, or fail the task).
- What happens when the consumer is shut down while tasks are in progress? The consumer should attempt a graceful shutdown, waiting for in-progress tasks to complete up to a configurable shutdown timeout before forcing termination. Unacknowledged messages return to the queue per standard queue behavior.
- What happens when the LLM never calls the "mark task completed" tool? The task should time out after the configured maximum processing duration and be treated as a failure, triggering retry logic.
- What happens when a task fails after retries and a result handler is configured? The result handler should receive a failure result (with error context) paired with the correlation metadata, so the originating system can be notified of the failure.
- What happens if a custom tool implementation accidentally includes correlation metadata in its response? The consumer's message handler is responsible for the initial separation; correlation metadata is never passed into the LLM processing context, so custom tools have no access to it by design.
- What happens if the visibility timeout heartbeat fails (e.g., queue connection temporarily lost)? The consumer should log the failure and continue processing the task. If the connection is not restored before the queue's visibility timeout expires, the message may become visible to another consumer, but the current consumer still attempts to complete. The at-least-once delivery model and consumer-side idempotency assumption handle this scenario.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST continuously poll a configured message queue for new messages and process them as tasks.
- **FR-002**: System MUST send each task's prompt to an LLM along with all registered tools (both built-in and custom).
- **FR-003**: System MUST provide a built-in "mark task completed" tool that the LLM calls to signal successful task completion, accepting a result payload.
- **FR-004**: System MUST provide a built-in "mark task failed" tool that the LLM calls to explicitly signal it cannot complete a task, accepting a structured failure reason.
- **FR-005**: When the LLM calls "mark task failed", the system MUST invoke the result handler with a failure status, the failure reason, and the correlation metadata, then remove the message from the queue (no retry, since the LLM has determined the task is not completable).
- **FR-006**: System MUST remove successfully completed messages from the queue after the LLM marks them complete and the result handler has been invoked.
- **FR-007**: System MUST create a fully isolated LLM conversation for each task with no shared state between tasks. The only common element is the system prompt configured at the consumer level or overridden per-message by the message handler.
- **FR-008**: System MUST NOT carry over conversation history, tool results, or any context from one task's LLM conversation to another.
- **FR-009**: System MUST allow developers to register custom tools that the LLM can invoke during task processing.
- **FR-010**: System MUST allow developers to provide a custom message handler that controls how raw queue messages are transformed into LLM prompts and context.
- **FR-011**: System MUST provide a default message handler that extracts the prompt directly from the message body for standard message formats.
- **FR-012**: System MUST support a pluggable result handler that receives the LLM's task result and the message's correlation metadata after task completion.
- **FR-013**: System MUST provide a built-in response-queue result handler that publishes task results with correlation metadata to a configurable output queue.
- **FR-014**: When no result handler is configured, the system MUST log the task result with correlation metadata for observability without performing external delivery.
- **FR-015**: System MUST enforce a strict separation between LLM-visible data (prompt, tool context) and correlation metadata — correlation metadata MUST never be included in any LLM prompt, system instruction, or tool input/output.
- **FR-016**: System MUST route and deliver task results using deterministic code logic driven by correlation metadata, with no LLM involvement in routing decisions.
- **FR-017**: System MUST automatically extend the message visibility timeout at regular intervals while a task is actively being processed, preventing the queue from making the message visible to other consumers during long-running tasks.
- **FR-018**: The visibility timeout heartbeat MUST stop immediately when a task completes, fails, or times out.
- **FR-019**: System MUST retry failed tasks up to a configurable maximum retry count before moving them to a dead-letter destination.
- **FR-020**: System MUST enforce a configurable timeout per task, treating exceeded timeouts as failures.
- **FR-021**: System MUST support configurable concurrency, defaulting to processing one message at a time.
- **FR-022**: System MUST perform graceful shutdown when stopped, allowing in-progress tasks to complete within a configurable timeout.
- **FR-023**: System MUST surface tool execution errors back to the LLM as error responses rather than crashing the consumer.
- **FR-024**: System MUST log task lifecycle events (received, processing, completed, failed, retried, dead-lettered) for observability.
- **FR-025**: System MUST provide a well-defined configuration interface for all tunable parameters (queue source, concurrency, timeouts, retry limits, tools, message handler, result handler, system prompt).
- **FR-026**: System MUST be testable, with all external dependencies (queue, LLM) replaceable by test doubles.
- **FR-027**: System MUST include contract tests for each pluggable interface (queue adapter, message handler, result handler, custom tools) that validate implementations conform to the expected behavior contract.
- **FR-028**: System MUST include integration tests that exercise the full message-to-result loop using test doubles, covering the complete lifecycle: poll → parse → LLM conversation → tool calls → completion/failure → result handler invocation → message removal.

### Key Entities

- **Task Message**: A message from the queue representing a unit of work. Contains two distinct data layers: (1) LLM-visible data — an identifier, a prompt, and optional context metadata that the LLM may use; and (2) correlation metadata — routing and correlation data (e.g., correlation IDs, callback destinations, originating system identifiers) that is never exposed to the LLM and is used exclusively by deterministic code for result delivery and tracing.
- **Tool**: A capability exposed to the LLM during task processing. Has a name, description, input schema, and an execution function. Tools are either built-in (provided by the package — "mark task completed" and "mark task failed") or custom (provided by the developer).
- **Task Result**: The output produced when the LLM calls "mark task completed" or "mark task failed". Contains the completion status (success/failure), any result data or failure reason. After completion, the consumer pairs this with the original message's correlation metadata and passes both to the result handler.
- **Result Handler**: A pluggable component that receives a task result and correlation metadata after task completion. Responsible for delivering results to the originating system. Operates entirely in deterministic code with no LLM involvement. The package provides a built-in response-queue handler; developers can supply custom handlers.
- **Correlation Metadata**: Opaque routing and correlation data attached to a task message that is strictly excluded from the LLM's context. Used by the consumer and result handler for result routing, tracing, and correlation with the originating system.
- **Consumer Configuration**: The set of parameters that define how the consumer operates, including queue connection details, concurrency, timeouts, retry limits, registered tools, message handler, result handler, and a default system prompt shared across all tasks.
- **Message Handler**: A pluggable component responsible for transforming raw queue messages into the prompt and context that the LLM receives. Developers provide custom handlers to support different message formats.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A developer can configure and start a working consumer with custom tools in under 30 lines of configuration code.
- **SC-002**: 100% of successfully processed tasks result in the message being removed from the queue with no orphaned messages.
- **SC-003**: 100% of tasks that fail after exhausting retries are moved to the dead-letter destination with failure context preserved.
- **SC-004**: The consumer processes tasks concurrently up to the configured limit, achieving near-linear throughput scaling (e.g., concurrency of 5 processes ~5x the tasks per minute as concurrency of 1).
- **SC-005**: All core components (queue polling, message handling, tool execution, task completion, result handling) are covered by unit tests, integration tests for the full message-to-result loop, and contract tests for all pluggable interfaces, with at least 90% line coverage overall.
- **SC-006**: Graceful shutdown completes within the configured timeout for 100% of in-progress tasks under normal conditions.
- **SC-007**: A new consumer for a different task type can be created by a developer in under 1 hour using this package as a base, requiring only custom tool definitions and an optional message handler.

## Assumptions

- The queue system provides at-least-once delivery semantics and built-in visibility timeout (messages not acknowledged within a timeout become available for reprocessing).
- The LLM is capable of understanding tool definitions and making appropriate tool calls based on task prompts.
- Custom tools are synchronous or return promises; the consumer awaits their completion before continuing the LLM conversation turn.
- The default message format is a structured object with a `prompt` field; developers needing different formats provide a custom message handler.
- Task idempotency (handling duplicate deliveries) is the responsibility of the custom tool implementations, not the base consumer package.
- The consumer runs as a long-lived process (e.g., a service or worker), not as a short-lived function invocation.
