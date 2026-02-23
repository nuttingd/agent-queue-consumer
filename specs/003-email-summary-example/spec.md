# Feature Specification: Email Summary Example Project

**Feature Branch**: `003-email-summary-example`
**Created**: 2026-02-22
**Status**: Draft
**Input**: User description: "Create an example project in the repo demonstrating E2E email summarization with docker-compose, RabbitMQ, and the agent-queue-consumer"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Run the E2E Email Summarization Demo (Priority: P1)

A developer evaluating the agent-queue-consumer package wants to see a complete, working example of the system processing messages end-to-end. They clone the repository, start the environment with a single command, send a sample email message to the queue, and observe the agent summarize it and print the result.

**Why this priority**: This is the entire purpose of the example project — demonstrating the package in a realistic, runnable scenario. Without this, the example has no value.

**Independent Test**: Can be fully tested by running the environment, publishing a sample email message to the queue, and verifying a summary appears in the consumer's output within seconds.

**Acceptance Scenarios**:

1. **Given** the environment is started with a single command, **When** the developer waits for all services to become healthy, **Then** all containers (message broker, producer, consumer) are running and connected.
2. **Given** all services are healthy, **When** a sample email message is published to the queue, **Then** the consumer picks it up, summarizes the email content into one paragraph or less, and prints the summary to standard output via a tool call.
3. **Given** the consumer has processed a message, **When** the developer inspects the consumer output, **Then** the printed summary accurately captures the key points of the original email and is no longer than one paragraph.

---

### User Story 2 - Simulate Incoming Emails Automatically (Priority: P2)

A developer wants to see the system processing a stream of emails without manually publishing each one. A producer service automatically sends sample email messages to the queue at a steady pace so the developer can observe continuous processing.

**Why this priority**: Demonstrates the real-world pattern of continuous queue consumption without requiring manual message publishing. Builds on the core demo by adding automation.

**Independent Test**: Can be tested by starting the environment and observing that email messages arrive and summaries are printed to output without any manual intervention.

**Acceptance Scenarios**:

1. **Given** the environment is started, **When** the producer service begins running, **Then** it publishes sample email messages to the queue at a regular interval.
2. **Given** messages are flowing in, **When** the consumer processes each one, **Then** a summary is printed for each email, demonstrating continuous end-to-end processing.

---

### User Story 3 - Graceful Error Handling (Priority: P3)

A developer wants to see how the system handles malformed or problematic messages. When an unparseable message arrives, the consumer should handle it gracefully — logging an error and moving on — rather than crashing.

**Why this priority**: Demonstrates production-readiness patterns. Less critical than the happy path but important for showcasing the retry and dead-letter capabilities of the package.

**Independent Test**: Can be tested by manually publishing a malformed message to the queue and verifying the consumer logs an error without crashing, and continues processing subsequent valid messages.

**Acceptance Scenarios**:

1. **Given** the environment is running, **When** a malformed message (non-JSON or missing required fields) is published to the queue, **Then** the consumer logs an error, dead-letters the message, and continues processing.
2. **Given** a malformed message was handled, **When** a valid email message is published next, **Then** the consumer processes it normally and prints the summary.

---

### Edge Cases

- What happens when the message broker is temporarily unavailable? The consumer should retry connecting rather than crashing.
- What happens when the email body is empty? The consumer should produce a summary indicating there was no content to summarize.
- What happens when the email body is extremely long (over 10,000 words)? The consumer should still produce a single-paragraph summary without error.
- What happens when the consumer container starts before the message broker is ready? The consumer should wait and retry until the broker becomes available.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The example project MUST be self-contained within an `examples/email-summary/` directory in the repository
- **FR-002**: The example MUST include a container orchestration configuration that starts all required services (message broker, producer, consumer) with a single command
- **FR-003**: The message broker MUST be RabbitMQ, matching one of the package's built-in queue adapters
- **FR-004**: The consumer service MUST use the `RabbitMqQueueAdapter` from the agent-queue-consumer package to receive messages
- **FR-005**: The consumer MUST be configured with a system prompt that instructs the agent to summarize email content into one paragraph or less
- **FR-006**: The consumer MUST register a custom tool called `print_summary` that prints the summary text to standard output
- **FR-007**: The agent MUST call the `print_summary` tool to deliver its result, making summaries visible in the container logs
- **FR-008**: A producer service MUST publish sample email messages to the queue at a regular interval (every 10 seconds by default)
- **FR-009**: Sample email messages MUST be realistic in structure, containing fields such as sender, recipient, subject, and body
- **FR-010**: The consumer MUST handle malformed messages gracefully by logging errors and dead-lettering without crashing
- **FR-011**: All services MUST include health check configuration so the orchestration tool can report readiness
- **FR-012**: The example MUST include a README with setup instructions, prerequisites, and expected output
- **FR-013**: The consumer MUST shut down gracefully when receiving a termination signal, finishing any in-progress task before exiting

### Key Entities

- **Email Message**: A queue message representing an incoming email; contains sender, recipient, subject, and body text. Published by the producer and consumed by the agent.
- **Email Summary**: The output produced by the agent — a plain-text paragraph summarizing the email's key points. Delivered via the `print_summary` tool call to standard output.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user can start the full example environment with a single command and see email summaries appearing in output within 60 seconds
- **SC-002**: Each email summary produced is one paragraph or less (no more than 5 sentences)
- **SC-003**: The producer generates at least 3 distinct sample emails so the demo shows variety in processing
- **SC-004**: The example runs without requiring any external accounts, API keys for the message broker, or cloud infrastructure — fully local
- **SC-005**: A malformed message does not cause the consumer to crash; processing resumes with the next valid message

## Assumptions

- The developer has Docker and Docker Compose installed locally
- The developer has an Anthropic API key (required for the LLM agent) and will provide it as an environment variable
- The example references the agent-queue-consumer package via relative path from within the monorepo, not as an installed npm package
- The producer service is a simple script, not a real email server — it generates realistic-looking sample emails programmatically
- The example is intended for demonstration purposes; it is not a production-ready email processing pipeline
