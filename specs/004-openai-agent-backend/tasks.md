# Tasks: OpenAI-Compatible Agent Backend

**Input**: Design documents from `/specs/004-openai-agent-backend/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

---

## Phase 1: Setup

**Purpose**: Install the new dependency and create the directory structure

- [x] T001 Add `openai` as an optional peer dependency and dev dependency in `package.json` (follow existing adapter pattern: add to `peerDependencies`, `peerDependenciesMeta` with `optional: true`, and `devDependencies`)
- [x] T002 Create `src/backends/` directory and add barrel export file `src/backends/index.ts`

**Checkpoint**: `npm install` succeeds, build still passes, all 247 existing tests still pass

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Define the AgentBackend interface and refactor processTask to use it — MUST complete before user stories

- [x] T003 Create `src/types/agent-backend.ts` defining the `AgentBackend` interface per the contract in `contracts/agent-backend.md`: a single `processTask(task: TaskMessage, tools: ToolDefinition[], options: BackendProcessOptions): Promise<TaskResult>` method, plus the `BackendProcessOptions` type (`systemPrompt?`, `model?`, `taskTimeout?`, `maxTurns?`, `abortSignal?`)
- [x] T004 Export `AgentBackend` and `BackendProcessOptions` from `src/types/index.ts`
- [x] T005 Add optional `agentBackend?: AgentBackend` field to `ConsumerConfig` in `src/types/consumer-config.ts`
- [x] T006 Create `src/backends/claude-agent-backend.ts` implementing `AgentBackend` by extracting the existing Claude SDK logic from `src/core/task-processor.ts` — move `query()`, `createSdkMcpServer()`, `tool()` imports and the conversation loop into this class. Include the `toSdkTool()` conversion, MCP server setup, prompt building (with contextMetadata), timeout handling via AbortController, and the result detection loop. The behavior must be identical to the current `processTask()`.
- [x] T007 Refactor `src/core/task-processor.ts` to delegate to the `AgentBackend` interface: accept an `AgentBackend` in `TaskProcessorOptions`, construct built-in tools (`mark_task_completed`, `mark_task_failed`), combine with custom tools, build prompt with contextMetadata, then call `backend.processTask()`. Default to `ClaudeAgentBackend` when no backend is provided.
- [x] T008 Update `src/core/consumer.ts` to pass `this.config.agentBackend` through to `processTask()` via the options object
- [x] T009 Export `ClaudeAgentBackend` from `src/backends/index.ts` and from `src/index.ts`
- [x] T010 Verify all 247 existing tests still pass with the refactored code — run `npm test && npm run lint && npm run build`

**Checkpoint**: All existing tests pass. The refactoring is invisible to users — no public API change, Claude backend behavior is byte-for-byte identical. The `AgentBackend` interface is ready for new implementations.

---

## Phase 3: User Story 1 — Use an OpenAI-Compatible LLM to Process Tasks (Priority: P1) 🎯 MVP

**Goal**: A developer can configure the consumer with an OpenAI-compatible backend and process tasks with full tool calling parity

**Independent Test**: Configure a consumer with `OpenAiAgentBackend`, send a task, verify tool calls execute and task completes

### Implementation for User Story 1

- [x] T011 [US1] Create `src/backends/openai-agent-backend.ts` implementing `AgentBackend`: instantiate the `openai` SDK client with `apiKey`, optional `baseURL`, and optional `defaultHeaders`. Implement `processTask()` with a conversation loop: (1) build messages array with system message + user prompt, (2) convert ToolDefinition[] to OpenAI tool format using `z.toJSONSchema(z.object(tool.inputSchema))` for each tool's parameters, (3) call `client.chat.completions.create()` with model, messages, tools, and AbortSignal, (4) check response for tool_calls — if present, execute each tool handler (validate input with zod, catch errors), append tool results as `role: 'tool'` messages with `tool_call_id`, loop back, (5) if no tool_calls and no completion tool was called, check maxTurns and either continue or fail, (6) return TaskResult when a completion tool is called or maxTurns exhausted
- [x] T012 [US1] Handle parallel tool calls in `src/backends/openai-agent-backend.ts`: when `response.choices[0].message.tool_calls` contains multiple entries, execute all tool handlers (via `Promise.all` or sequential), and append all `role: 'tool'` result messages before the next LLM request
- [x] T013 [US1] Handle unknown tool calls in `src/backends/openai-agent-backend.ts`: when the LLM requests a tool not in the tools array, send an error result back to the LLM (`role: 'tool'` message with error text) so it can self-correct
- [x] T014 [US1] Implement timeout support in `src/backends/openai-agent-backend.ts`: create an internal AbortController, wire `taskTimeout` to `setTimeout(() => controller.abort(), taskTimeout)`, pass `{ signal }` as the second arg to `client.chat.completions.create()`, catch abort errors and return `{ status: 'failed', reason: 'Task timed out' }`
- [x] T015 [US1] Write unit tests in `tests/unit/backends/openai-agent-backend.test.ts`: mock the `openai` SDK client to test (1) single tool call round-trip, (2) multi-turn conversation with 3+ tool calls, (3) parallel tool calls in one response, (4) unknown tool handling, (5) `mark_task_completed` ends the loop with completed status, (6) `mark_task_failed` ends the loop with failed status, (7) maxTurns exceeded returns failure, (8) timeout returns failure, (9) API errors (401, 429, 500) are thrown as exceptions
- [x] T016 [US1] Write contract tests in `tests/contract/agent-backend.contract.test.ts`: create a `describeAgentBackend(name, createBackend)` shared test suite (following the `describeQueueAdapter` pattern) that verifies the parity checklist from `contracts/agent-backend.md` — both `ClaudeAgentBackend` and `OpenAiAgentBackend` must pass the same contract tests with mocked LLM responses
- [x] T017 [US1] Export `OpenAiAgentBackend` from `src/backends/index.ts` and from `src/index.ts`
- [x] T018 [US1] Verify all tests pass — run `npm test && npm run lint && npm run build`

**Checkpoint**: OpenAI backend works with mocked SDK. Full tool calling parity verified via contract tests. All existing tests still pass.

---

## Phase 4: User Story 2 — Choose Between Backends at Configuration Time (Priority: P2)

**Goal**: Developer selects backend via ConsumerConfig, Claude remains default

**Independent Test**: Create two consumers with different backends, verify both process the same task identically

### Implementation for User Story 2

- [x] T019 [US2] Add subpath export `./openai-backend` in `package.json` exports pointing to `dist/backends/openai-agent-backend.*` (following the adapter subpath pattern), and add `src/backends/openai-agent-backend.ts` as a tsup entry point in `tsup.config.ts`
- [x] T020 [US2] Update `examples/basic/` consumer example (if exists) or add a usage comment in `src/backends/openai-agent-backend.ts` showing how to configure the consumer with the OpenAI backend: `new AgentQueueConsumer({ agentBackend: new OpenAiAgentBackend({ apiKey, model }), ... })`
- [x] T021 [US2] Write integration test in `tests/integration/backend-selection.integration.test.ts` verifying: (1) consumer with no `agentBackend` uses Claude (default), (2) consumer with `OpenAiAgentBackend` uses OpenAI, (3) both produce identical TaskResult for the same mock task

**Checkpoint**: Backend selection works at config time. Default behavior unchanged.

---

## Phase 5: User Story 3 — Custom Base URL for Self-Hosted Providers (Priority: P3)

**Goal**: Developer can point the OpenAI backend at any OpenAI-compatible endpoint

**Independent Test**: Configure backend with custom baseURL, verify requests go to that URL

### Implementation for User Story 3

- [x] T022 [US3] Add unit test in `tests/unit/backends/openai-agent-backend.test.ts` verifying: (1) custom `baseURL` is passed to the OpenAI client constructor, (2) default behavior when no baseURL specified uses standard OpenAI endpoint
- [x] T023 [US3] Verify the `baseURL` configuration works by checking the `openai` client instance is constructed with the provided baseURL in `src/backends/openai-agent-backend.ts` (this should already work from T011 — this task validates it explicitly)

**Checkpoint**: Custom base URL configuration works. No code changes needed if T011 already passes the baseURL to the client constructor.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, exports cleanup, final validation

- [x] T024 Update `README.md` to add an "Agent Backends" section documenting: available backends (Claude default, OpenAI), configuration examples for each, custom base URL usage, and the `AgentBackend` interface for custom implementations
- [x] T025 Run full validation: `npm test && npm run lint && npm run build && npm pack --dry-run` to verify package exports, types, and all tests pass
- [x] T026 Verify backward compatibility: confirm the email-summary example still works without any changes (it uses no `agentBackend` config, so it should default to Claude)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 (dependency installed)
- **User Story 1 (Phase 3)**: Depends on Phase 2 (AgentBackend interface + refactored processTask)
- **User Story 2 (Phase 4)**: Depends on Phase 3 (OpenAiAgentBackend exists)
- **User Story 3 (Phase 5)**: Depends on Phase 3 (OpenAiAgentBackend exists)
- **Polish (Phase 6)**: Depends on all user stories complete

### Within Phase 2 (Foundational)

1. T003 → T004 → T005 (types first)
2. T006 (Claude backend extraction — depends on T003 for interface)
3. T007 (processTask refactor — depends on T006)
4. T008 (consumer update — depends on T007)
5. T009 (exports — depends on T006)
6. T010 (validation — depends on all above)

### Within Phase 3 (User Story 1)

1. T011 (core implementation)
2. T012, T013, T014 depend on T011 (enhancements to the same file — sequential)
3. T015, T016 can start after T011 (different files) — [P] eligible but T016 also needs T006 for Claude backend
4. T017 (exports — after T011)
5. T018 (validation — after all above)

### Parallel Opportunities

- T003, T004, T005 are sequential (same concern, ordered dependencies)
- T015 and T016 can run in parallel (different test files)
- US2 (T019-T021) and US3 (T022-T023) can run in parallel after US1 completes
- T024, T025, T026 are independent in the polish phase

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (T001-T002)
2. Complete Phase 2: Foundational (T003-T010)
3. Complete Phase 3: User Story 1 (T011-T018)
4. **STOP and VALIDATE**: OpenAI backend works with full tool calling parity

### Incremental Delivery

1. Setup → dependency installed
2. Foundational → AgentBackend interface extracted, Claude backend preserved
3. User Story 1 → OpenAI backend with tool calling parity (MVP!)
4. User Story 2 → Clean config-time backend selection + subpath export
5. User Story 3 → Custom base URL validation
6. Polish → README, final validation

---

## Notes

- The `openai` package is an optional peer dep — users only install it if they use the OpenAI backend
- `z.toJSONSchema()` (native zod v4) converts ZodRawShape → JSON Schema for OpenAI tool format
- The Claude backend wraps the existing logic — no behavior change for current users
- The refactoring in Phase 2 is the riskiest part — existing test suite is the safety net
- Contract tests ensure both backends behave identically for the parity checklist
