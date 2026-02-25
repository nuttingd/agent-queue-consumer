# Contract: Message Format

## Producer → RabbitMQ Queue Payload

The producer publishes JSON messages to the `email-tasks` queue. Each message must conform to the `TaskMessage` interface expected by the consumer's `DefaultMessageHandler`.

### Required Format

```json
{
  "taskId": "email-<sequence>",
  "prompt": "Summarize the following email:\n\nFrom: <sender>\nTo: <recipient>\nSubject: <subject>\n\n<body>",
  "correlationMetadata": {}
}
```

### Field Constraints

| Field | Type | Required | Constraint |
|-------|------|----------|------------|
| `taskId` | string | Yes | Non-empty; unique per message (e.g., `email-1`, `email-2`) |
| `prompt` | string | Yes | Non-empty; contains full email content formatted for the LLM |
| `correlationMetadata` | object | Yes | Can be empty `{}`; not exposed to the LLM |
| `contextMetadata` | object | No | Optional structured data visible to the LLM |

### RabbitMQ Publish Properties

| Property | Value |
|----------|-------|
| Queue | `email-tasks` |
| Durable | `true` |
| Persistent | `true` (delivery mode 2) |
| Content-Type | `application/json` |
| Message ID | Same as `taskId` |

## Consumer → STDOUT (print_summary Tool)

The agent calls the `print_summary` tool with the summary text. The tool prints to STDOUT in a structured format.

### Tool Input Schema

```json
{
  "summary": "string (1-5 sentences, one paragraph)"
}
```

### STDOUT Output Format

```
[print_summary] From: <sender> | Subject: <subject>
Summary: <summary text>
```

## Queue Topology

The producer asserts the queue at startup. Both producer and consumer use the same queue name.

| Resource | Name | Created By |
|----------|------|------------|
| Queue | `email-tasks` | Producer (assertQueue, durable: true) |
| Dead-letter exchange | `email-tasks-dlx` | Consumer config (deadLetterExchange option) |
