# Contract: MessageHandler

## Purpose

Transforms raw queue messages into structured `TaskMessage` objects, enforcing the trust boundary between LLM-visible data and correlation metadata.

## Interface

```typescript
interface MessageHandler {
  parse(message: QueueMessage): Promise<TaskMessage>;
}
```

## Behavioral Contract

### parse(message)
- MUST return a `TaskMessage` with a non-empty `taskId` and non-empty `prompt`
- MUST return `correlationMetadata` as an object (empty `{}` if no correlation data present)
- MUST NOT include any correlation metadata content in `prompt`, `contextMetadata`, or `systemPrompt`
- MUST throw a descriptive error if the message body cannot be parsed (invalid JSON, missing required fields)
- The thrown error MUST include enough context to identify the problematic message (e.g., message ID)
- `contextMetadata` and `systemPrompt` are optional — omit if not present in the raw message
- MUST be a pure transformation — no side effects, no network calls, no state mutation

## Trust Boundary Invariant

The `parse` method is the **single point of enforcement** for the correlation metadata trust boundary. After this method returns:
- Everything in `prompt`, `contextMetadata`, and `systemPrompt` may be seen by the LLM
- Everything in `correlationMetadata` is guaranteed to never reach the LLM

Implementations MUST treat this boundary as a security invariant, not a convenience.

## Default Implementation

The `DefaultMessageHandler` expects a JSON body with this shape:

```json
{
  "taskId": "string (required)",
  "prompt": "string (required)",
  "contextMetadata": { "...optional" },
  "correlationMetadata": { "...optional, defaults to {}" },
  "systemPrompt": "string (optional)"
}
```
