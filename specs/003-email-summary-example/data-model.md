# Data Model: Email Summary Example Project

## Entities

### TaskMessage (Queue Payload)

The JSON payload published to the RabbitMQ queue. Must conform to the `TaskMessage` interface expected by `DefaultMessageHandler`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| taskId | string | Yes | Unique identifier for each email task (e.g., `email-1`, `email-2`) |
| prompt | string | Yes | The full email content formatted as a prompt for the LLM agent |
| contextMetadata | object | No | Structured email metadata (sender, recipient, subject) for LLM context |
| correlationMetadata | object | No | Routing/correlation data; defaults to `{}`. Not exposed to the LLM |
| systemPrompt | string | No | Per-message system prompt override; not used in this example (global prompt used instead) |

### Sample Email

The structured data the producer uses internally before formatting into a TaskMessage prompt.

| Field | Type | Description |
|-------|------|-------------|
| from | string | Sender email address |
| to | string | Recipient email address |
| subject | string | Email subject line |
| body | string | Full email body text |

### Email Summary (Output)

The output produced by the LLM agent, delivered via the `print_summary` tool call.

| Field | Type | Description |
|-------|------|-------------|
| summary | string | Plain-text paragraph (1-5 sentences) summarizing the email's key points |

## Relationships

```text
Sample Email → (formatted by producer) → TaskMessage → (published to RabbitMQ queue)
TaskMessage → (consumed by agent) → Email Summary → (printed to STDOUT via print_summary tool)
```

## Lifecycle

1. **Producer** creates a sample email, formats it into a TaskMessage JSON, and publishes to the `email-tasks` queue
2. **RabbitMQ** holds the message until the consumer picks it up
3. **Consumer** receives the message via `RabbitMqQueueAdapter`, the `DefaultMessageHandler` parses it into a `TaskMessage`
4. **Agent** processes the task — reads the email prompt, generates a summary, calls `print_summary` tool
5. **Consumer** acknowledges the message (success) or dead-letters it (parse failure / max retries exceeded)

## Queue Topology

| Resource | Name | Properties |
|----------|------|------------|
| Queue | `email-tasks` | Durable, used by both producer and consumer |
| Dead-letter exchange | `email-tasks-dlx` | Receives dead-lettered messages for inspection |
