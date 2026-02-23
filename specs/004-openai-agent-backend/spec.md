# Feature Specification: OpenAI-Compatible Agent Backend

**Feature Branch**: `004-openai-agent-backend`
**Created**: 2026-02-22
**Status**: Draft
**Input**: User description: "we're extending this to support other agent backends (currently only Claude is supported). We should allow any OpenAI-compatible LLM and create absolute parity, so full tool call support, etc"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Use an OpenAI-Compatible LLM to Process Queue Tasks (Priority: P1)

A developer configures the agent-queue-consumer to use an OpenAI-compatible LLM (e.g., OpenAI GPT, a self-hosted model, or any provider exposing an OpenAI-compatible chat completions endpoint) instead of Claude. The consumer processes tasks from the queue identically — receiving messages, invoking the LLM with tools, and completing or failing tasks — regardless of which backend is selected.

**Why this priority**: This is the core value of the feature. Without a working OpenAI-compatible backend that supports tool calls, there is nothing else to build on. This unlocks the entire non-Claude LLM ecosystem.

**Independent Test**: Configure a consumer with the OpenAI backend, send a task message to the queue, and verify the LLM processes it, calls the appropriate tools (including `mark_task_completed`), and the task completes successfully.

**Acceptance Scenarios**:

1. **Given** a consumer configured with an OpenAI-compatible backend and a valid API key, **When** a task message is published to the queue, **Then** the consumer invokes the LLM, the LLM calls the registered tools, and the task completes with a result.
2. **Given** a consumer configured with an OpenAI-compatible backend, **When** the LLM returns a tool call, **Then** the consumer executes the tool handler and sends the result back to the LLM for the next turn.
3. **Given** a consumer configured with an OpenAI-compatible backend, **When** the LLM calls `mark_task_completed` or `mark_task_failed`, **Then** the task finishes with the appropriate status, identical to the Claude backend behavior.
4. **Given** a consumer configured with an OpenAI-compatible backend, **When** the LLM does not call a completion tool within the maximum number of turns, **Then** the task is marked as failed with a clear reason.

---

### User Story 2 - Choose Between Claude and OpenAI Backends at Configuration Time (Priority: P2)

A developer selects which agent backend to use when constructing the consumer. The choice is made at configuration time and applies to all tasks processed by that consumer instance. The developer provides backend-specific credentials (e.g., API key, base URL) alongside the shared configuration (tools, system prompt, concurrency).

**Why this priority**: Users need a clean way to select their backend. Without this, users would need to manually wire up the backend themselves, defeating the purpose of the library.

**Independent Test**: Create two consumer instances — one with the Claude backend and one with the OpenAI backend — and verify both process the same task message with identical observable behavior (task completes, tools are called, result is delivered).

**Acceptance Scenarios**:

1. **Given** a developer creating a consumer, **When** they specify the OpenAI backend with an API key and optional base URL, **Then** the consumer uses the OpenAI-compatible endpoint for all LLM interactions.
2. **Given** a developer creating a consumer, **When** they specify the Claude backend (current default behavior), **Then** the consumer behaves identically to the existing implementation with no changes required.
3. **Given** a developer creating a consumer, **When** they omit the backend configuration entirely, **Then** the consumer defaults to the Claude backend for backward compatibility.

---

### User Story 3 - Connect to Self-Hosted or Alternative OpenAI-Compatible Providers (Priority: P3)

A developer points the OpenAI backend at a custom base URL (e.g., a self-hosted vLLM, Ollama, Azure OpenAI, or any third-party provider that exposes the OpenAI chat completions API). The consumer works the same regardless of the underlying provider, as long as the provider supports the chat completions endpoint with tool calling.

**Why this priority**: Many teams use self-hosted models or alternative providers. Supporting custom base URLs makes the feature useful beyond just OpenAI's hosted API.

**Independent Test**: Configure a consumer with a custom base URL pointing to a local or alternative OpenAI-compatible endpoint, send a task, and verify it completes successfully.

**Acceptance Scenarios**:

1. **Given** a consumer configured with a custom base URL, **When** a task is processed, **Then** the consumer sends requests to the specified URL instead of the default OpenAI endpoint.
2. **Given** a consumer configured with a custom base URL that supports tool calling, **When** the LLM returns tool calls, **Then** the consumer handles them identically to the standard OpenAI backend.
3. **Given** a consumer configured with a base URL that does not support tool calling, **When** a task is processed, **Then** the consumer fails the task with a clear error indicating the provider does not support required capabilities.

---

### Edge Cases

- What happens when the OpenAI API returns a rate limit error (HTTP 429)? The consumer should let the error propagate so the existing retry/dead-letter mechanism handles it.
- What happens when the LLM returns a tool call for a tool that is not registered? The consumer should send an error response back to the LLM indicating the tool was not found, allowing the LLM to self-correct.
- What happens when the LLM returns multiple parallel tool calls in a single response? All tool calls should be executed and their results sent back in the next request.
- What happens when the API key is invalid or missing? The consumer should fail the task with a clear authentication error on the first attempt.
- What happens when the LLM returns a response with no tool calls and no completion tool was called? The task should be marked as failed after exhausting the maximum number of turns.
- What happens when switching from the Claude backend to the OpenAI backend? All existing consumer configuration (tools, system prompt, concurrency, retries) should work without modification.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST support processing queue tasks using any LLM that exposes an OpenAI-compatible chat completions endpoint with tool calling support.
- **FR-002**: System MUST allow the developer to select the agent backend at consumer construction time.
- **FR-003**: System MUST default to the Claude backend when no backend is explicitly specified, preserving full backward compatibility.
- **FR-004**: System MUST translate the package's tool definitions (name, description, input schema, handler) into the OpenAI function calling format automatically.
- **FR-005**: System MUST support multi-turn conversations with the OpenAI backend, sending tool results back to the LLM after each tool call.
- **FR-006**: System MUST support parallel tool calls (multiple tool calls in a single LLM response) when the provider returns them.
- **FR-007**: System MUST enforce a maximum number of conversation turns (default: 50) to prevent infinite loops, consistent with the Claude backend.
- **FR-008**: System MUST support task timeouts that abort in-flight LLM requests, consistent with the Claude backend.
- **FR-009**: System MUST support a configurable base URL for the OpenAI-compatible endpoint to enable self-hosted and alternative providers.
- **FR-010**: System MUST pass the system prompt to the OpenAI backend as a system message in the chat completions request.
- **FR-011**: System MUST support model selection for the OpenAI backend (e.g., `gpt-4o`, `gpt-4o-mini`, or any model string the provider accepts).
- **FR-012**: System MUST use the same tool definition interface (`ToolDefinition`) for both backends — developers should not need to write backend-specific tool code.
- **FR-013**: System MUST handle the built-in tools (`mark_task_completed`, `mark_task_failed`) identically across both backends.
- **FR-014**: System MUST propagate LLM errors (rate limits, auth failures, server errors) as task processing failures so the existing retry and dead-letter mechanisms apply.

### Key Entities

- **Agent Backend**: Represents an LLM execution strategy. Receives a prompt, system prompt, and tool definitions; manages the multi-turn conversation loop; returns when a completion tool is called or turns are exhausted.
- **Tool Call**: A request from the LLM to execute a registered tool. Contains the tool name and input arguments. The backend executes the handler and feeds the result back to the LLM.
- **Conversation Turn**: A single round-trip of sending a message to the LLM and receiving a response. May contain text, tool calls, or both.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A task processed via the OpenAI backend produces the same observable outcome (task status, result content, tool calls executed) as the same task processed via the Claude backend.
- **SC-002**: All existing tests continue to pass without modification after the backend abstraction is introduced.
- **SC-003**: Developers can switch from Claude to an OpenAI-compatible backend by changing only the backend configuration — no tool definitions, message handlers, result handlers, or other consumer configuration needs to change.
- **SC-004**: The OpenAI backend correctly handles at least 3 consecutive tool call turns in a single task (demonstrating full multi-turn support).
- **SC-005**: The consumer with the OpenAI backend processes tasks within the same timeout and retry guarantees as the Claude backend.

## Assumptions

- The OpenAI-compatible provider supports the chat completions API with function/tool calling (the `tools` parameter in the request). Providers that only support basic chat without tools are out of scope for tool-based tasks.
- The developer is responsible for providing valid API credentials for their chosen provider.
- The maximum turns limit (default: 50) is sufficient for the vast majority of tool-based task workflows.
- The existing `ToolDefinition` interface (using Zod schemas for input validation) can be converted to JSON Schema for the OpenAI function calling format without loss of fidelity.
- Streaming responses from the OpenAI API are not required for this feature — standard (non-streaming) chat completions are sufficient.

## Out of Scope

- Streaming responses from the OpenAI API (can be added later as an optimization).
- Support for non-chat-completions APIs (e.g., legacy completions endpoint, embeddings, image generation).
- Automatic model fallback between backends (e.g., try OpenAI, fall back to Claude).
- Cost tracking or token usage reporting.
- Support for vision/multimodal inputs in task messages.
