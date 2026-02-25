# Data Model: OpenAI-Compatible Agent Backend

## Entities

### AgentBackend (new interface)

Represents an LLM execution strategy that processes a task through a multi-turn conversation with tool calling.

| Field | Type | Description |
|-------|------|-------------|
| processTask | function | Receives task input and tool definitions, manages the conversation loop, returns a TaskResult |

**Input to processTask**:
- `prompt`: string — the user message to send to the LLM
- `systemPrompt`: string (optional) — system message for the conversation
- `model`: string (optional) — model identifier
- `tools`: ToolDefinition[] — all tools (built-in + custom)
- `taskTimeout`: number (optional) — timeout in milliseconds
- `onToolResult`: callback — called when a built-in tool sets the task result

**Output**: TaskResult `{ taskId, status, result?, reason? }`

**Lifecycle**: Stateless per invocation. Each task gets a fresh conversation.

### OpenAiBackendConfig (new entity)

Configuration for the OpenAI-compatible backend.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| apiKey | string | yes | API key for the OpenAI-compatible provider |
| model | string | yes | Model identifier (e.g., `gpt-4o`, `gpt-4o-mini`) |
| baseURL | string | no | Custom base URL for self-hosted/alternative providers |
| maxTurns | number | no | Maximum conversation turns (default: 50) |

### ClaudeBackendConfig (new entity — wraps existing behavior)

Configuration for the Claude backend (existing behavior, now explicit).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| model | string | no | Claude model identifier |
| maxTurns | number | no | Maximum conversation turns (default: 50) |

Note: The Claude backend uses the Claude Agent SDK's `query()` function which manages its own authentication via the CLI environment.

### Existing Entities (unchanged)

- **TaskMessage**: `{ taskId, prompt, contextMetadata?, correlationMetadata, systemPrompt? }` — unchanged
- **TaskResult**: `{ taskId, status: 'completed' | 'failed', result?, reason? }` — unchanged
- **ToolDefinition**: `{ name, description, inputSchema: ZodRawShape, handler }` — unchanged
- **ToolResult**: `{ content: Array<{ type: 'text', text: string }>, isError? }` — unchanged
- **ConsumerConfig**: Extended with optional `agentBackend` field

## Relationships

```
ConsumerConfig
  ├── queueAdapter: QueueAdapter
  ├── agentBackend?: AgentBackend        ← NEW (defaults to Claude)
  ├── tools?: ToolDefinition[]
  ├── systemPrompt?: string
  ├── model?: string
  └── ...existing fields...

AgentBackend (interface)
  ├── ClaudeAgentBackend (implements)    ← wraps existing processTask logic
  └── OpenAiAgentBackend (implements)    ← NEW
        └── uses: openai SDK client

processTask() function
  └── delegates to: agentBackend.processTask()
```

## State Transitions

Task processing follows the same state flow regardless of backend:

```
RECEIVED → PROCESSING → COMPLETED
                      → FAILED (tool called mark_task_failed)
                      → FAILED (max turns exhausted)
                      → FAILED (timeout)
                      → FAILED (LLM error)
```
