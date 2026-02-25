# Research: Agent Queue Consumer

**Date**: 2026-02-22
**Branch**: `001-agent-queue-consumer`

## Decision 1: LLM SDK

**Decision**: Use `@anthropic-ai/claude-agent-sdk` with MCP-based custom tools.

**Rationale**: The Claude Agent SDK provides `query()` — an async generator that manages the full agent loop (message → tool calls → responses → completion). Custom tools are defined via `tool()` helper with Zod schemas and registered through `createSdkMcpServer()`. Each `query()` call is a self-contained conversation, which maps directly to our per-task isolation requirement (FR-007/FR-008). The SDK handles the tool call/response loop internally, so the consumer only needs to set up tools and iterate the generator.

**Alternatives considered**:
- `@anthropic-ai/sdk` (raw Messages API): Would require manually implementing the tool call loop. More control but significantly more code for the same outcome.
- OpenAI/other LLM SDKs: User specified Claude; the Agent SDK is the purpose-built solution.

**Key API surface**:
- `query({ prompt, options })` — async generator returning `SDKAssistantMessage | SDKResultMessage`
- `tool(name, description, zodSchema, handler)` — defines a tool
- `createSdkMcpServer({ name, version, tools })` — registers tools as an MCP server
- Options: `mcpServers`, `maxTurns`, `systemPrompt`, `model`, `allowedTools`
- Tool naming: `mcp__{server_name}__{tool_name}`

## Decision 2: Queue Adapter (Primary Implementation)

**Decision**: Abstract `QueueAdapter` interface with an SQS implementation using `@aws-sdk/client-sqs`.

**Rationale**: SQS is the example queue mentioned in the spec. The adapter pattern decouples the consumer from any specific queue. The SQS adapter uses `ReceiveMessageCommand` with long polling (WaitTimeSeconds=20), `DeleteMessageCommand` for acknowledgment, and `ChangeMessageVisibilityCommand` for heartbeating.

**Alternatives considered**:
- `sqs-consumer` library: Popular (~1.5M weekly downloads) but SQS-specific and doesn't support the adapter pattern. Its architecture informed our design.
- BullMQ (Redis-based): Good API design reference for worker/concurrency patterns, but Redis-specific.
- Direct SQS only (no adapter): Would prevent plugging in other queue systems.

**Key patterns adopted**:
- Long polling with `WaitTimeSeconds: 20` for efficient polling
- `AbortController` for canceling in-flight polls during shutdown
- Heartbeat via `ChangeMessageVisibility` at 50% of visibility timeout
- `ChangeMessageVisibility(0)` to release messages during forced shutdown
- `MaxNumberOfMessages = min(10, availableSlots)` to avoid over-fetching

## Decision 3: Concurrency Model

**Decision**: Semaphore-based concurrency control in the consumer orchestrator.

**Rationale**: A simple token/semaphore pattern where the polling loop only fetches messages when slots are available. This prevents over-fetching (which wastes visibility timeout) and provides natural backpressure. The polling loop calculates `MaxNumberOfMessages = min(10, availableSlots)` to request only what can be processed.

**Alternatives considered**:
- Worker pool pattern: More complex, no clear benefit for this use case.
- Prefetch buffer: Risk of messages sitting in buffer consuming visibility timeout before processing starts.
- Per-message pollers (N independent loops): Wasteful API calls.

## Decision 4: Testing Framework and Strategy

**Decision**: Vitest with three test tiers — unit, integration, contract.

**Rationale**: Vitest has first-class TypeScript support, Jest-compatible API, and natively supports the contract test factory pattern (exported functions wrapping `describe` blocks). Contract tests are exported from a `./testing` subpath so implementors can validate their adapters.

**Alternatives considered**:
- Jest: Requires `ts-jest` or SWC transformer; slower startup. Vitest is API-compatible.
- Mocha + Chai: More manual setup, no built-in mocking.

**Test structure**:
- **Unit** (`*.test.ts`): Each component in isolation with vi.fn() mocks
- **Integration** (`*.integration.test.ts`): Full loop using in-memory fakes
- **Contract** (`*.contract.test.ts`): Exported suites run against fakes; implementors import and run against their adapters
- **Fakes**: `InMemoryQueueAdapter`, `RecordingResultHandler`, etc. — shipped in `./testing` subpath

## Decision 5: Built-in Tool Design

**Decision**: Two MCP tools registered on an internal `_builtin` server — `mark_task_completed` and `mark_task_failed`. Both signal the consumer via a shared abort/completion mechanism.

**Rationale**: The tools need to break the agent loop. When the LLM calls either tool, the tool handler sets a completion signal (e.g., resolves a Promise or sets a flag) that the consumer checks after each `query()` iteration. The completion tool accepts a result payload; the failure tool accepts a reason string. Both operate within the normal MCP tool flow.

**Alternatives considered**:
- Single tool with status field: Less clear intent in the LLM's prompt; two distinct tools give the LLM unambiguous options.
- Custom stop mechanism outside MCP: Would break the standard tool pattern and require special handling.

## Decision 6: Correlation Metadata Isolation

**Decision**: The `MessageHandler.parse()` method returns a `TaskMessage` with two separate fields: `prompt` (+ optional `contextMetadata`) for LLM-visible data, and `correlationMetadata` for routing data. The consumer only passes `prompt`/`contextMetadata` to the LLM. Correlation Metadata is held in the consumer's orchestration layer and passed directly to the `ResultHandler` after completion.

**Rationale**: This is the simplest enforcement of the trust boundary. The message handler is the single point where raw queue messages are split into LLM-visible and LLM-invisible layers. Since custom tools receive only what the LLM provides (tool inputs from the LLM's context), and the consumer never injects correlation metadata into the LLM conversation, tools have no access to it by design.

**Alternatives considered**:
- Encryption of correlation metadata: Over-engineered; the simpler approach of never passing it to the LLM is sufficient.
- Separate message envelope: Essentially the same approach but with different naming.

## Decision 7: Project Configuration

**Decision**: TypeScript 5.x, ESM modules, Node.js 18+, `tsup` for bundling, `vitest` for testing.

**Rationale**: Modern TypeScript library defaults. ESM is the forward-looking module system. `tsup` produces both ESM and CJS outputs for maximum compatibility. Node 18+ is the current LTS baseline.

**Key dependencies**:
- `@anthropic-ai/claude-agent-sdk` — LLM agent loop and tool definitions
- `zod` — tool input schema definitions (required by Agent SDK)
- `@aws-sdk/client-sqs` — SQS adapter (optional peer dependency)
- `vitest` — testing (dev dependency)
- `tsup` — bundling (dev dependency)
- `typescript` — compilation (dev dependency)
