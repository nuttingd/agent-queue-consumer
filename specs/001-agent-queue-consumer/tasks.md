# Tasks: Agent Queue Consumer

**Input**: Design documents from `/specs/001-agent-queue-consumer/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Included — spec explicitly requires "well tested" and clarification session established unit + integration + contract testing philosophy.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization, dependency installation, and tooling configuration

- [X] T001 Initialize package.json with name `agent-queue-consumer`, ESM type, subpath exports (`.`, `./sqs`, `./testing`), and scripts (`build`, `test`, `test:unit`, `test:integration`, `test:contract`, `lint`, `format`). Install dependencies: `@anthropic-ai/claude-agent-sdk`, `zod` (production); `@aws-sdk/client-sqs` (optional peer dep); `typescript`, `tsup`, `vitest`, `eslint`, `prettier` (dev)
- [X] T002 Configure TypeScript in tsconfig.json (target ES2022, module NodeNext, strict mode, declaration emit, outDir dist/, include src/), tsup in tsup.config.ts (ESM + CJS dual output, entry points for `.`, `./sqs`, `./testing`, dts generation), and Vitest in vitest.config.ts (three named projects: unit `tests/unit/**/*.test.ts`, integration `tests/integration/**/*.integration.test.ts`, contract `tests/contract/**/*.contract.test.ts`)
- [X] T003 [P] Configure ESLint with TypeScript plugin and Prettier integration. Add .eslintrc.cjs and .prettierrc. Add .gitignore for node_modules/, dist/, coverage/

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core type definitions, interfaces, and test infrastructure that ALL user stories depend on

**CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 [P] Define core data types in src/types/: QueueMessage (id, body, attributes, receiveCount, handle) in queue-message.ts, TaskMessage (taskId, prompt, contextMetadata?, correlationMetadata, systemPrompt?) in task-message.ts, TaskResult (taskId, status, result?, reason?) in task-result.ts. Include JSDoc documenting the trust boundary on TaskMessage fields
- [X] T005 [P] Define pluggable interfaces in src/types/: QueueAdapter (receive, acknowledge, reject, extendVisibility, deadLetter, start, stop) in queue-adapter.ts, MessageHandler (parse) in message-handler.ts, ResultHandler (handle) in result-handler.ts, ToolDefinition (name, description, inputSchema, handler) and ToolResult in tool-definition.ts. Follow behavioral contracts in specs/001-agent-queue-consumer/contracts/
- [X] T006 Define ConsumerConfig type in src/types/consumer-config.ts per data-model.md (queueAdapter, messageHandler?, resultHandler?, tools?, systemPrompt?, model?, concurrency?, maxRetries?, taskTimeout?, heartbeatInterval?, shutdownTimeout?). Create barrel export in src/types/index.ts re-exporting all types. Create main package export in src/index.ts
- [X] T007 [P] Implement InMemoryQueueAdapter fake in src/testing/fakes/in-memory-queue-adapter.ts. Must satisfy QueueAdapter contract: internal message array, receive returns and tracks visibility, acknowledge removes, reject makes visible, extendVisibility updates timeout, deadLetter moves to separate array, start/stop are no-ops. Include an `enqueue(body)` helper for test setup
- [X] T008 [P] Implement RecordingResultHandler fake in src/testing/fakes/recording-result-handler.ts. Records all (result, correlationMetadata) pairs in a public `handled` array for assertion. Satisfies ResultHandler contract
- [X] T009 [P] Implement StubMessageHandler fake in src/testing/fakes/stub-message-handler.ts. Default behavior: parse JSON body into TaskMessage per DefaultMessageHandler logic. Allow override via constructor for custom parse behavior
- [X] T010 [P] Implement TestMessageFactory helper in src/testing/helpers/test-message-factory.ts. Factory functions: `createQueueMessage(overrides?)`, `createTaskMessage(overrides?)`, `createTaskResult(overrides?)` with sensible defaults including sample correlation metadata
- [X] T011 [P] Create QueueAdapter contract test suite in src/testing/contract/queue-adapter.contract-tests.ts. Export `describeQueueAdapter({ createInstance, teardown? })` function wrapping a describe block. Test: receive returns empty array when no messages, receive returns messages, acknowledge removes message, acknowledge is idempotent, reject makes message available again, extendVisibility extends timeout, deadLetter moves message, start/stop are safe to call multiple times
- [X] T012 [P] Create MessageHandler and ResultHandler contract test suites in src/testing/contract/message-handler.contract-tests.ts and result-handler.contract-tests.ts. MessageHandler suite: parse returns valid TaskMessage, parse throws on invalid body, correlationMetadata defaults to {}. ResultHandler suite: handles completed status, handles failed status, handles concurrent calls. Create testing barrel export in src/testing/index.ts

**Checkpoint**: All types, interfaces, fakes, and contract test suites ready — user story implementation can begin

---

## Phase 3: User Story 1 — Basic Queue Consumption and Task Processing (Priority: P1) MVP

**Goal**: End-to-end loop: poll queue → parse message → LLM conversation with built-in tools → mark completed/failed → result handler → acknowledge message

**Independent Test**: Start consumer with InMemoryQueueAdapter containing a task, verify LLM processes it, completion tool is called, result handler receives result + correlation metadata, and message is removed from queue

### Tests for User Story 1

- [X] T013 [P] [US1] Write unit tests for built-in tools in tests/unit/tools/mark-task-completed.test.ts and tests/unit/tools/mark-task-failed.test.ts. Test: tool returns correct ToolResult format, completion tool sets task result with status 'completed' and payload, failure tool sets task result with status 'failed' and reason, both tools signal completion to the consumer via shared mechanism
- [X] T014 [P] [US1] Write unit tests for DefaultMessageHandler in tests/unit/handlers/default-message-handler.test.ts. Test: parses valid JSON with all fields, parses minimal JSON (taskId + prompt only) with correlationMetadata defaulting to {}, throws on invalid JSON, throws on missing taskId, throws on missing prompt, does not leak correlationMetadata into prompt/contextMetadata/systemPrompt
- [X] T015 [P] [US1] Write unit tests for LoggingResultHandler in tests/unit/handlers/logging-result-handler.test.ts. Test: logs completed result with correlation metadata, logs failed result with correlation metadata, does not throw
- [X] T016 [P] [US1] Write unit test for VisibilityHeartbeat in tests/unit/core/visibility-heartbeat.test.ts. Test: calls extendVisibility at configured interval, stops on dispose, logs but does not throw if extendVisibility fails
- [X] T017 [US1] Write unit test for TaskProcessor in tests/unit/core/task-processor.test.ts. Test: creates isolated LLM conversation per task, includes built-in tools in MCP server, sends prompt and system prompt to LLM, handles mark_task_completed tool call and returns TaskResult, handles mark_task_failed tool call and returns TaskResult, times out if LLM never calls completion tool, does not include correlationMetadata in any LLM-visible data
- [X] T018 [US1] Write unit test for AgentQueueConsumer in tests/unit/core/consumer.test.ts. Test: polls queue adapter on start, delegates to task processor for each message, calls result handler with TaskResult + correlationMetadata, acknowledges message after successful completion, acknowledges message after explicit failure (no retry), stops polling on stop(), starts and stops heartbeat per message
- [X] T019 [US1] Write integration test for basic task lifecycle in tests/integration/task-lifecycle.integration.test.ts. Test end-to-end with InMemoryQueueAdapter and RecordingResultHandler: enqueue a message, start consumer, verify result handler received result with correct correlationMetadata, verify message removed from queue. Test both completed and failed paths

### Implementation for User Story 1

- [X] T020 [P] [US1] Implement mark_task_completed tool in src/tools/mark-task-completed.ts. Define MCP tool using Agent SDK `tool()` helper with Zod schema accepting a `result` field (any JSON). On invocation: create TaskResult with status 'completed', signal completion via callback/promise provided during construction
- [X] T021 [P] [US1] Implement mark_task_failed tool in src/tools/mark-task-failed.ts. Define MCP tool using Agent SDK `tool()` helper with Zod schema accepting a `reason` string. On invocation: create TaskResult with status 'failed', signal completion via callback/promise
- [X] T022 [P] [US1] Implement DefaultMessageHandler in src/handlers/default-message-handler.ts. Parse JSON body, extract taskId, prompt, contextMetadata?, correlationMetadata (default {}), systemPrompt?. Validate required fields. Throw descriptive error with message ID on invalid input
- [X] T023 [P] [US1] Implement LoggingResultHandler in src/handlers/logging-result-handler.ts. Log TaskResult and correlationMetadata at info level using console.log (or configurable logger). Handle both completed and failed statuses
- [X] T024 [US1] Implement VisibilityHeartbeat in src/core/visibility-heartbeat.ts. Accept QueueAdapter, QueueMessage, and interval. Start periodic timer calling adapter.extendVisibility(). Provide stop() method. Catch and log extendVisibility errors without throwing. Clean up timer on stop
- [X] T025 [US1] Implement TaskProcessor in src/core/task-processor.ts. Accept TaskMessage (LLM-visible fields only), ConsumerConfig, and custom tools. Create MCP server with built-in tools (mark_task_completed, mark_task_failed) plus custom tools. Call Agent SDK `query()` with prompt, system prompt, model, and MCP server. Iterate async generator until completion signal or timeout. Return TaskResult. Enforce task isolation: no state shared between invocations
- [X] T026 [US1] Implement AgentQueueConsumer in src/core/consumer.ts. Constructor accepts ConsumerConfig, applies defaults (concurrency=1, maxRetries=3, etc.). start(): begin polling loop — receive(1) from adapter, parse via messageHandler, start heartbeat, delegate to TaskProcessor, invoke resultHandler with result + correlationMetadata, acknowledge message, loop. stop(): set shutdown flag, wait for in-progress task. Handle mark_task_failed: invoke result handler then acknowledge (no retry). Update src/index.ts to export AgentQueueConsumer and all public types

**Checkpoint**: US1 complete — basic end-to-end queue consumption working. Consumer can poll, process via LLM, handle completion/failure, and acknowledge messages

---

## Phase 4: User Story 2 — Task Result Reporting with Correlation Metadata (Priority: P2)

**Goal**: Pluggable result handler with built-in response-queue handler. Correlation Metadata strictly isolated from LLM context

**Independent Test**: Send a message with correlation metadata, verify the LLM never sees it, verify result handler receives it paired with the task result

### Tests for User Story 2

- [X] T027 [P] [US2] Write unit test for ResponseQueueResultHandler in tests/unit/handlers/response-queue-result-handler.test.ts. Test: publishes JSON message containing TaskResult + correlationMetadata to output queue adapter, handles both completed and failed results, does not throw on transient queue errors
- [X] T028 [US2] Write integration test for correlation metadata isolation in tests/integration/correlation-metadata-isolation.integration.test.ts. Test: send message with correlationMetadata containing correlationId and callbackUrl, intercept/record all data passed to LLM (prompt, tool inputs, tool outputs, system instructions), assert correlationMetadata fields are absent from all LLM-visible data, assert result handler received the correlationMetadata intact

### Implementation for User Story 2

- [X] T029 [US2] Implement ResponseQueueResultHandler in src/handlers/response-queue-result-handler.ts. Accept a QueueAdapter for the output queue in constructor. On handle(): serialize { result, correlationMetadata } as JSON and send to output queue via adapter. Catch and log transient errors without throwing. Export from src/index.ts
- [X] T030 [US2] Run contract test suite against ResponseQueueResultHandler in tests/contract/response-queue-result-handler.contract.test.ts. Import describeResultHandler from src/testing/ and run against ResponseQueueResultHandler with InMemoryQueueAdapter as the output queue

**Checkpoint**: US2 complete — result handlers are pluggable, response-queue handler works, correlation metadata provably isolated from LLM

---

## Phase 5: User Story 3 — Pluggable Custom Tools (Priority: P3)

**Goal**: Developers register custom tools that the LLM can invoke during task processing. Tool errors surfaced to LLM as error responses

**Independent Test**: Register a custom calculator tool, send a task requiring calculation, verify LLM calls the tool and uses the result

### Tests for User Story 3

- [X] T031 [P] [US3] Write integration test for custom tool usage in tests/integration/custom-tools.integration.test.ts. Test: register a simple custom tool (e.g., calculator), send task requiring it, verify LLM calls tool, verify tool result incorporated in task completion. Test tool error handling: register a tool that returns isError:true, verify error surfaced to LLM and LLM can still complete/fail the task. Test multiple custom tools registered simultaneously

### Implementation for User Story 3

- [X] T032 [US3] Enhance TaskProcessor in src/core/task-processor.ts to wrap custom tool handlers with error catching — if a custom tool handler throws, catch the error and return { content: [{ type: 'text', text: error.message }], isError: true } so the LLM receives a tool error response instead of the consumer crashing (FR-023). Ensure custom tools and built-in tools coexist on the same MCP server

**Checkpoint**: US3 complete — custom tools work alongside built-in tools, errors handled gracefully

---

## Phase 6: User Story 4 — Pluggable Message Processing (Priority: P4)

**Goal**: Developers provide custom message handlers to support different message formats and per-message system prompt overrides

**Independent Test**: Provide a custom message handler, send a non-standard message, verify LLM receives the transformed prompt and custom system instructions

### Tests for User Story 4

- [X] T033 [P] [US4] Write integration test for custom message handler in tests/integration/custom-message-handler.integration.test.ts. Test: configure consumer with custom handler that transforms a non-standard message format into TaskMessage, send message in custom format, verify LLM receives transformed prompt. Test per-message system prompt override. Test that default handler still works when no custom handler configured
- [X] T034 [US4] Run contract test suite against DefaultMessageHandler in tests/contract/default-message-handler.contract.test.ts. Import describeMessageHandler from src/testing/ and run against DefaultMessageHandler

### Implementation for User Story 4

- [X] T035 [US4] Verify and finalize MessageHandler pluggability in src/core/consumer.ts — ensure consumer uses configured messageHandler (or DefaultMessageHandler), passes per-message systemPrompt override from TaskMessage to TaskProcessor, and handles messageHandler.parse() errors by logging and dead-lettering the message without retry (invalid messages are not retryable)

**Checkpoint**: US4 complete — custom message handlers work, per-message system prompts supported

---

## Phase 7: User Story 5 — Error Handling and Retry (Priority: P5)

**Goal**: Failed tasks retry up to configurable limit, then dead-letter. Timeout enforcement. Result handler notified of failures after retry exhaustion

**Independent Test**: Send a message that causes processing failure, verify retries up to max, verify message dead-lettered with failure context, verify result handler receives failure notification

### Tests for User Story 5

- [X] T036 [P] [US5] Write unit test for retry and timeout logic in tests/unit/core/consumer.test.ts (extend existing file). Test: retry on LLM error up to maxRetries, dead-letter after maxRetries exhausted, dead-letter includes failure reason, timeout triggers failure, result handler receives failure result + correlationMetadata on dead-letter, invalid/empty prompt dead-lettered without retry
- [X] T037 [US5] Write integration test for error handling in tests/integration/error-handling.integration.test.ts. Test end-to-end: message that triggers LLM timeout retries and eventually dead-letters, verify dead-letter queue contains message, verify result handler received failure with correlationMetadata preserved

### Implementation for User Story 5

- [X] T038 [US5] Add retry logic to AgentQueueConsumer in src/core/consumer.ts. On task processor error or timeout: check message.receiveCount against maxRetries. If retries remaining: call adapter.reject(message) to make message visible for reprocessing. If retries exhausted: call adapter.deadLetter(message, reason), invoke resultHandler with failure status + correlationMetadata. Add task timeout enforcement: wrap TaskProcessor call with configurable timeout, abort LLM conversation on expiry
- [X] T039 [US5] Handle invalid messages in src/core/consumer.ts. If messageHandler.parse() throws: log the error, call adapter.deadLetter(message, parseError.message) immediately without retry (invalid messages are permanently bad)

**Checkpoint**: US5 complete — retry, timeout, and dead-letter logic working. Failed tasks properly reported to result handler

---

## Phase 8: User Story 6 — Configurable Concurrency (Priority: P6)

**Goal**: Consumer processes N tasks simultaneously with semaphore-based concurrency control. Graceful shutdown waits for in-progress tasks

**Independent Test**: Set concurrency to 3, publish 5 messages, verify 3 processed simultaneously and remaining 2 wait for slots

### Tests for User Story 6

- [X] T040 [P] [US6] Write unit test for ConcurrencyManager in tests/unit/core/concurrency-manager.test.ts. Test: acquire returns immediately when slots available, acquire blocks when all slots taken, release frees a slot, availableSlots returns correct count, concurrent acquire calls resolve in order
- [X] T041 [US6] Write integration test for concurrency in tests/integration/concurrency.integration.test.ts. Test: set concurrency=3, enqueue 5 messages, verify 3 processing simultaneously (use timing/counters), verify remaining 2 process after slots free. Test graceful shutdown: start processing with concurrency=3, call stop(), verify in-progress tasks complete within shutdownTimeout, verify no new messages picked up after stop

### Implementation for User Story 6

- [X] T042 [P] [US6] Implement ConcurrencyManager in src/core/concurrency-manager.ts. Semaphore pattern: constructor accepts max concurrency. acquire() returns a promise that resolves when a slot is available. release() frees a slot and resolves next pending acquire. availableSlots() returns current free count
- [X] T043 [US6] Update AgentQueueConsumer in src/core/consumer.ts to use ConcurrencyManager. Polling loop: calculate maxMessages = min(10, availableSlots), only poll when slots available. Process messages concurrently (Promise pool). Graceful shutdown: stop polling, await all in-progress tasks (with shutdownTimeout), release unfinished messages via adapter.reject(). Listen for SIGTERM/SIGINT if running as standalone process

**Checkpoint**: US6 complete — concurrency control and graceful shutdown working

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: SQS adapter, contract validation, package exports, and final cleanup

- [X] T044 [P] Implement SqsQueueAdapter in src/adapters/sqs/sqs-queue-adapter.ts. Implement QueueAdapter using @aws-sdk/client-sqs: receive via ReceiveMessageCommand with long polling (WaitTimeSeconds=20), acknowledge via DeleteMessageCommand, reject via ChangeMessageVisibilityCommand(timeout=0), extendVisibility via ChangeMessageVisibilityCommand, deadLetter via SendMessageCommand to configured DLQ URL + DeleteMessageCommand. Map SQS MessageId→id, Body→body, Attributes→attributes, ApproximateReceiveCount→receiveCount, ReceiptHandle→handle. Support AbortSignal for canceling receive. Create adapter barrel export in src/adapters/sqs/index.ts
- [X] T045 [P] Run contract test suite against InMemoryQueueAdapter in tests/contract/in-memory-queue-adapter.contract.test.ts. Import describeQueueAdapter from src/testing/ and run against InMemoryQueueAdapter to validate the fake itself
- [X] T046 [P] Finalize all package exports. Verify src/index.ts exports: AgentQueueConsumer, all types/interfaces, DefaultMessageHandler, LoggingResultHandler, ResponseQueueResultHandler. Verify src/adapters/sqs/index.ts exports SqsQueueAdapter. Verify src/testing/index.ts exports all contract test suites, all fakes, and TestMessageFactory
- [X] T047 [P] Add lifecycle event logging throughout src/core/consumer.ts per FR-024: log at info level for received, processing, completed, failed, retried, dead_lettered events. Include taskId and relevant context in each log entry
- [X] T048 Validate quickstart examples from specs/001-agent-queue-consumer/quickstart.md compile correctly. Create a minimal examples/ directory with a working example (examples/basic-consumer.ts) that imports from the package and demonstrates the < 30 lines configuration (SC-001)
- [X] T049 Final test suite run: execute all unit, integration, and contract tests. Verify 90%+ line coverage (SC-005). Fix any failures. Run eslint and prettier across all source files

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion — BLOCKS all user stories
- **User Stories (Phase 3–8)**: All depend on Foundational phase completion
  - US1 (P1): First — delivers the MVP
  - US2 (P2): After US1 (builds on result handler flow)
  - US3 (P3): After US1 (builds on tool registration in task processor)
  - US4 (P4): After US1 (builds on message handler flow)
  - US5 (P5): After US1 (adds retry/timeout to consumer loop)
  - US6 (P6): After US5 (concurrency manager wraps the retry-aware consumer)
- **Polish (Phase 9)**: After US6 (all core logic complete)

### User Story Dependencies

- **US1 (P1)**: Depends only on Phase 2. Delivers MVP — end-to-end task processing
- **US2 (P2)**: Depends on US1 (needs consumer + result handler infrastructure)
- **US3 (P3)**: Depends on US1 (needs task processor with tool registration)
- **US4 (P4)**: Depends on US1 (needs consumer with message handler pipeline)
- **US5 (P5)**: Depends on US1 (adds retry to the existing consumer loop)
- **US6 (P6)**: Depends on US5 (concurrency wraps retry-aware consumer)

### Within Each User Story

- Tests written FIRST — verify they fail before implementation
- Types/interfaces before implementations
- Core components before orchestration
- Unit tests before integration tests
- Implementation must make all tests pass

### Parallel Opportunities

**Phase 2**: T004–T012 are ALL parallelizable (different files, no interdependencies)

**Phase 3 (US1)**: Tests T013–T016 are parallelizable. Implementation T020–T023 are parallelizable (different files). T024→T025→T026 are sequential (heartbeat → processor → consumer)

**Phase 4–8**: Test tasks marked [P] can run in parallel with other [P] tasks in the same phase

**Phase 9**: T044–T047 are all parallelizable

---

## Parallel Example: User Story 1

```bash
# Launch all tests in parallel (different files):
Task: "Unit tests for built-in tools" (T013)
Task: "Unit tests for default handlers" (T014)
Task: "Unit tests for logging result handler" (T015)
Task: "Unit test for visibility heartbeat" (T016)

# Launch parallel implementations (different files):
Task: "Implement mark_task_completed" (T020)
Task: "Implement mark_task_failed" (T021)
Task: "Implement DefaultMessageHandler" (T022)
Task: "Implement LoggingResultHandler" (T023)

# Sequential chain (dependencies):
Task: "Implement VisibilityHeartbeat" (T024) → "Implement TaskProcessor" (T025) → "Implement Consumer" (T026)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational types + test infrastructure
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Run all tests, verify end-to-end lifecycle works
5. Deploy/demo if ready — consumer can poll, process via LLM, complete/fail tasks

### Incremental Delivery

1. Setup + Foundational → Foundation ready
2. Add US1 → Test independently → **MVP!** (basic queue consumption)
3. Add US2 → Test independently → Result reporting + correlation metadata
4. Add US3 → Test independently → Custom tools
5. Add US4 → Test independently → Custom message handlers
6. Add US5 → Test independently → Error handling + retries
7. Add US6 → Test independently → Concurrency + graceful shutdown
8. Polish → SQS adapter, contract validation, examples

### Parallel Team Strategy

With multiple developers after Phase 2 completes:
- Developer A: US1 (MVP — critical path)
- After US1: Developer A takes US5 (retry), Developer B takes US2 (result handlers), Developer C takes US3 (custom tools)
- US4, US6 follow once dependencies met

---

## Notes

- [P] tasks = different files, no dependencies — safe to parallelize
- [Story] label maps task to specific user story for traceability
- Each user story is independently completable and testable after Phase 2
- Tests follow TDD: write first, verify they fail, then implement
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- The SQS adapter (T044) is in Polish because the core consumer is queue-agnostic; all user stories use InMemoryQueueAdapter for testing
