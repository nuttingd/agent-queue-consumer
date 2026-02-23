# Research: OpenAI-Compatible Agent Backend

## Decision 1: OpenAI Node.js SDK

- **Decision**: Use the official `openai` npm package (v6.x)
- **Rationale**: First-party, actively maintained, supports tool calling, AbortController, custom base URL out of the box. Standard for all OpenAI-compatible providers.
- **Alternatives considered**: Raw HTTP fetch (too much boilerplate), third-party wrappers (unnecessary abstraction)

## Decision 2: Zod to JSON Schema Conversion

- **Decision**: Use Zod v4's native `z.toJSONSchema()` method
- **Rationale**: Built into zod v4 which we already depend on. No external library needed. The `zod-to-json-schema` package is deprecated for zod v4.
- **Alternatives considered**: `zod-to-json-schema` (deprecated/broken for v4), `@alcyone-labs/zod-to-json-schema` (fork, unnecessary when native exists), OpenAI SDK Zod helpers (too OpenAI-specific)

## Decision 3: Backend Abstraction Boundary

- **Decision**: Extract the LLM interaction into an `AgentBackend` interface. The current `processTask()` function becomes the orchestrator that delegates to a backend.
- **Rationale**: The coupling point is clear — `processTask()` imports `query`, `tool`, `createSdkMcpServer` from the Claude Agent SDK. Everything above (consumer, message handler, result handler) and below (tool definitions, task message/result types) is backend-agnostic. The abstraction should sit between processTask and the SDK.
- **Alternatives considered**:
  - Wrapping at the consumer level (too high — would duplicate orchestration logic)
  - Wrapping individual SDK functions (too granular — each backend has different APIs)

## Decision 4: OpenAI Tool Calling Format

- **Decision**: Convert `ToolDefinition` to OpenAI's `tools` array format: `{ type: "function", function: { name, description, parameters: <JSON Schema> } }`
- **Rationale**: This is the standard OpenAI chat completions tool format. The `parameters` field is JSON Schema, which `z.toJSONSchema(z.object(inputSchema))` produces directly.
- **Alternatives considered**: Using OpenAI's `strict: true` mode (good for validation but not all providers support it — make it optional)

## Decision 5: Multi-Turn Conversation Loop

- **Decision**: The OpenAI backend manages its own conversation loop: send messages → check for tool_calls → execute tools → send results → repeat until completion tool called or maxTurns reached.
- **Rationale**: The Claude backend already handles this internally via the `query()` async generator. The OpenAI backend needs an equivalent loop using `client.chat.completions.create()` in a while loop checking `finish_reason === 'tool_calls'`.
- **Alternatives considered**: Using streaming (out of scope per spec), using the OpenAI Agents SDK (too opinionated, not compatible with all providers)

## Decision 6: Parallel Tool Calls

- **Decision**: When the OpenAI response contains multiple `tool_calls`, execute all handlers and send all results back in a single request.
- **Rationale**: OpenAI returns parallel tool calls by default. Each result must include the `tool_call_id` to correlate with the request. This is a natural fit for `Promise.all()`.
- **Alternatives considered**: Sequential execution (slower, no advantage), disabling parallel calls (loses capability)

## Decision 7: AbortController for Timeouts

- **Decision**: Pass AbortController signal to the OpenAI client via the request options `{ signal }` parameter.
- **Rationale**: The OpenAI SDK natively supports AbortController as a second parameter to `client.chat.completions.create()`. This gives parity with the Claude backend's timeout mechanism.
- **Alternatives considered**: Manual timeout with promise racing (more complex, less clean)

## Decision 8: Custom Base URL

- **Decision**: Accept a `baseURL` option in the OpenAI backend config and pass it to the OpenAI client constructor.
- **Rationale**: The `openai` SDK supports `baseURL` in the constructor. This enables vLLM, Ollama, Azure OpenAI, and any other OpenAI-compatible endpoint.
- **Alternatives considered**: Environment variable only (less flexible, harder to configure per-consumer)

## Decision 9: Backward Compatibility Strategy

- **Decision**: Default to Claude backend when no `agentBackend` is specified in ConsumerConfig. The existing behavior is preserved with zero changes required.
- **Rationale**: FR-003 requires backward compatibility. The Claude backend wraps the existing `processTask` logic.
- **Alternatives considered**: Breaking change requiring explicit backend selection (violates FR-003)

## Decision 10: Package Dependency Strategy

- **Decision**: Make `openai` an optional peer dependency (like the queue adapters). Only required if the developer uses the OpenAI backend.
- **Rationale**: Follows the existing pattern — `amqplib`, `bullmq`, `@google-cloud/pubsub`, `@azure/service-bus` are all optional peer deps. Users shouldn't be forced to install the OpenAI SDK if they only use Claude.
- **Alternatives considered**: Hard dependency (bloats installs for Claude-only users), bundling (version conflicts)
