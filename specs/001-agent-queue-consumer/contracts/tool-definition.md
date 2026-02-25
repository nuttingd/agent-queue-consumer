# Contract: ToolDefinition

## Purpose

Defines a custom tool that the LLM can invoke during task processing. Follows the Claude Agent SDK's `tool()` pattern.

## Interface

```typescript
interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: ZodType<any>;
  handler: (input: any) => Promise<ToolResult>;
}

interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}
```

## Behavioral Contract

### name
- MUST match pattern `^[a-zA-Z0-9_-]{1,64}$`
- MUST NOT conflict with built-in tool names (`mark_task_completed`, `mark_task_failed`)

### description
- SHOULD be 3+ sentences describing what the tool does, when to use it, and what it returns
- MUST be plain text (no markdown or special formatting)

### inputSchema
- MUST be a valid Zod schema
- MUST be serializable to JSON Schema (the Agent SDK converts it for the LLM)

### handler(input)
- Input will be pre-validated against `inputSchema` by the Agent SDK
- MUST return a `ToolResult` with at least one content item
- MUST set `isError: true` if the operation failed (this surfaces the error to the LLM as a tool error response, allowing it to adapt)
- MUST NOT throw unhandled exceptions — catch errors and return `{ content: [...], isError: true }`
- MAY perform async operations (network calls, DB queries, etc.)
- MUST NOT access correlation metadata (it is not available in the tool execution context by design)

## Registration

Custom tools are registered via `ConsumerConfig.tools`. The consumer packages them into an MCP server alongside the built-in tools. The LLM sees them as `mcp__custom_tools__{name}` (or similar, depending on server naming).

## Error Handling

If a tool handler throws an unhandled exception, the consumer catches it and returns a tool error response to the LLM (FR-023). The LLM can then decide how to proceed.
