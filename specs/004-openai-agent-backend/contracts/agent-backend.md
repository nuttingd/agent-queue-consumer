# Contract: AgentBackend Interface

## Overview

The `AgentBackend` interface defines the contract for LLM execution strategies. Any backend that implements this interface can be used with `AgentQueueConsumer` to process tasks.

## Interface

```typescript
interface AgentBackend {
  processTask(
    task: TaskMessage,
    tools: ToolDefinition[],
    options: BackendProcessOptions,
  ): Promise<TaskResult>;
}

interface BackendProcessOptions {
  systemPrompt?: string;
  model?: string;
  taskTimeout?: number;
  maxTurns?: number;
  abortSignal?: AbortSignal;
}
```

## Contract Rules

### Input

1. `task.prompt` is the primary user message. If `task.contextMetadata` is non-empty, append it as `\n\nContext:\n<JSON>` to the prompt.
2. `task.correlationMetadata` MUST NOT be sent to the LLM.
3. `task.systemPrompt` overrides `options.systemPrompt` if both are provided.
4. `tools` always includes `mark_task_completed` and `mark_task_failed` as the first two entries.

### Tool Execution

5. When the LLM requests a tool call, the backend MUST:
   a. Find the matching tool by name from the `tools` array
   b. Parse the input arguments (validate against the tool's inputSchema)
   c. Call `tool.handler(input)` and capture the result
   d. Send the result back to the LLM for the next turn
6. If the LLM requests a tool that is not in the `tools` array, the backend MUST send an error message back to the LLM (not throw).
7. If the LLM requests multiple parallel tool calls, the backend MUST execute all of them and send all results back.

### Completion

8. The task is complete when `mark_task_completed` or `mark_task_failed` is called by the LLM. The backend MUST return the corresponding `TaskResult`.
9. If the LLM conversation ends without calling a completion tool (e.g., max turns reached, LLM says "stop" without tool call), the backend MUST return `{ status: 'failed', reason: 'LLM conversation ended without calling a completion tool' }`.
10. If `maxTurns` is exceeded, the backend MUST stop and return a failed TaskResult.

### Timeouts & Cancellation

11. If `taskTimeout` is set, the backend MUST abort the LLM request after that duration and return `{ status: 'failed', reason: 'Task timed out' }`.
12. If `abortSignal` is triggered, the backend MUST stop processing immediately.

### Error Handling

13. LLM API errors (rate limits, auth failures, network errors) MUST be thrown as exceptions (not returned as TaskResult). The consumer's retry/dead-letter mechanism handles them.
14. Tool handler errors MUST be caught and sent back to the LLM as error results (not thrown).

## Implementations

### ClaudeAgentBackend

Wraps the existing Claude Agent SDK `query()` call. Uses MCP server for tools. Behavior identical to current `processTask()` in `src/core/task-processor.ts`.

### OpenAiAgentBackend

Uses the `openai` SDK's `client.chat.completions.create()` in a loop. Converts `ToolDefinition` to OpenAI function format via `z.toJSONSchema()`. Manages message history internally per task.

## Parity Checklist

Both backends MUST produce identical behavior for:

| Behavior | Expected |
|----------|----------|
| Single tool call | Execute and return result to LLM |
| Multiple sequential tool calls | Handle each turn |
| Parallel tool calls | Execute all, return all results |
| `mark_task_completed` called | Return `{ status: 'completed', result: ... }` |
| `mark_task_failed` called | Return `{ status: 'failed', reason: ... }` |
| No completion tool called | Return `{ status: 'failed', reason: 'LLM conversation ended...' }` |
| Timeout | Return `{ status: 'failed', reason: 'Task timed out' }` |
| LLM API error | Throw exception |
| Unknown tool requested | Send error back to LLM |
