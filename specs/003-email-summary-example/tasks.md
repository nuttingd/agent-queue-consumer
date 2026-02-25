# Tasks: Email Summary Example Project

**Input**: Design documents from `/specs/003-email-summary-example/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

---

## Phase 1: Setup

**Purpose**: Create the example project directory structure and shared infrastructure files

- [x] T001 Create example project directory structure: `examples/email-summary/` with subdirectories as defined in plan.md
- [x] T002 Create `examples/email-summary/.env.example` with `ANTHROPIC_API_KEY=your-key-here` template and comments explaining required variables
- [x] T003 Create `examples/email-summary/Dockerfile` using `node:20-slim` base, installing tsx, with WORKDIR `/repo` expecting the monorepo root to be bind-mounted at runtime
- [x] T004 Create `examples/email-summary/docker-compose.yml` with three services: `rabbitmq` (image: `rabbitmq:3-management`, ports 5672/15672, healthcheck using `rabbitmq-diagnostics -q ping` with `start_period: 15s`), `producer`, and `consumer` — both Node services using the shared Dockerfile with `volumes: [../../:/repo]` and `depends_on: rabbitmq: condition: service_healthy`. Consumer requires `ANTHROPIC_API_KEY` env var. Producer and consumer use `npx tsx` to run their respective scripts.

**Checkpoint**: `docker compose config` validates without errors in `examples/email-summary/`

---

## Phase 2: Foundational

**Purpose**: Create shared data and utility code used by both producer and consumer

- [x] T005 Create `examples/email-summary/sample-emails.ts` with an exported array of 5-6 realistic sample email objects, each containing `from`, `to`, `subject`, and `body` fields. Emails should cover diverse topics: meeting request, project status update, support ticket, newsletter digest, urgent escalation, and a thank-you note. Bodies should be 3-8 sentences each.

**Checkpoint**: `sample-emails.ts` compiles without errors

---

## Phase 3: User Story 1 — Run the E2E Email Summarization Demo (Priority: P1) 🎯 MVP

**Goal**: Developer starts the environment with a single command and sees email summaries printed to STDOUT

**Independent Test**: Run `docker compose up`, observe that the consumer prints email summaries to STDOUT within 60 seconds

### Implementation for User Story 1

- [x] T006 [US1] Create `examples/email-summary/consumer.ts` — import `AgentQueueConsumer` from `../../src/index.js` and `RabbitMqQueueAdapter` from `../../src/adapters/rabbitmq/index.js`. Configure adapter with `url: process.env.RABBITMQ_URL ?? 'amqp://rabbitmq:5672'`, `queueName: 'email-tasks'`, `deadLetterExchange: 'email-tasks-dlx'`. Register a `print_summary` tool (zod schema: `{ summary: z.string() }`) whose handler logs `[print_summary]` with the summary text to STDOUT and returns success. Set system prompt instructing the agent to summarize the email into one paragraph (max 5 sentences) and call `print_summary` with the result. Include a `connectWithRetry` wrapper that retries `adapter.start()` up to 10 times with 3-second delays on ECONNREFUSED. Wire up SIGTERM/SIGINT for graceful shutdown.
- [x] T007 [US1] Create `examples/email-summary/producer.ts` — use amqplib directly to connect to `process.env.RABBITMQ_URL ?? 'amqp://rabbitmq:5672'`, `assertQueue('email-tasks', { durable: true })`, then publish one sample email every 10 seconds as a JSON `TaskMessage` (`{ taskId: 'email-N', prompt: 'Summarize the following email:\n\nFrom: ...\nTo: ...\nSubject: ...\n\n<body>', correlationMetadata: {} }`). Cycle through the sample emails array from `sample-emails.ts`. Include a connection retry wrapper similar to the consumer. Log each publish to STDOUT. Handle SIGTERM for graceful shutdown.

**Checkpoint**: `docker compose up` starts all 3 services; producer publishes emails; consumer prints summaries to STDOUT

---

## Phase 4: User Story 2 — Simulate Incoming Emails Automatically (Priority: P2)

**Goal**: The producer runs continuously, publishing varied emails so the developer sees ongoing processing without manual intervention

**Independent Test**: Start the environment and observe at least 3 different email summaries appear in consumer output without any manual action

### Implementation for User Story 2

- [x] T008 [US2] Enhance `examples/email-summary/producer.ts` — add a sequence counter that cycles through all sample emails, logging the email subject with each publish. After cycling through all emails, wrap around to the beginning with an incremented batch number in the taskId (e.g., `email-1-batch-2`). Ensure each published message has a unique `taskId` and `messageId`.

**Checkpoint**: Producer continuously sends varied emails; consumer processes each with distinct summaries

---

## Phase 5: User Story 3 — Graceful Error Handling (Priority: P3)

**Goal**: Malformed messages are handled gracefully — logged, dead-lettered, and processing continues

**Independent Test**: Publish a malformed message via RabbitMQ management UI; verify consumer logs error and processes the next valid message normally

### Implementation for User Story 3

- [x] T009 [US3] Verify error handling in `examples/email-summary/consumer.ts` — ensure the `AgentQueueConsumer` config has `maxRetries: 3` set. The package's built-in `DefaultMessageHandler` already throws on invalid JSON and missing required fields, and the consumer core already dead-letters unparseable messages. No additional code needed if the consumer is configured correctly — this task verifies the behavior works by reviewing the consumer config and documenting the expected error handling flow in the README.

**Checkpoint**: Malformed messages are dead-lettered; consumer continues processing valid messages

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation and final validation

- [x] T010 Create `examples/email-summary/README.md` with: project overview, prerequisites (Docker, Docker Compose, Anthropic API key), setup instructions (`cp .env.example .env`, edit API key, `docker compose up`), expected output showing sample summaries, how to inspect the queue via RabbitMQ Management UI at localhost:15672, how to send a custom message, how to send a malformed message to test error handling, and how to stop the environment
- [x] T011 End-to-end validation: run `docker compose up` in `examples/email-summary/`, verify all 3 services start, producer publishes emails, consumer prints summaries, and `docker compose down` cleans up. Verify `docker compose config` is valid YAML.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 (directory structure exists)
- **User Story 1 (Phase 3)**: Depends on Phase 2 (sample emails exist)
- **User Story 2 (Phase 4)**: Depends on Phase 3 (producer exists to enhance)
- **User Story 3 (Phase 5)**: Depends on Phase 3 (consumer exists to verify)
- **Polish (Phase 6)**: Depends on all user stories being complete

### Within User Story 1

1. T006 (consumer) and T007 (producer) can run in parallel — different files
2. Both depend on T005 (sample emails) for the email data import

### Parallel Opportunities

- T006 and T007 are [P]-eligible (different files) but both import from `sample-emails.ts` so they depend on T005
- T008 and T009 depend on different Phase 3 files, but T008 modifies `producer.ts` (written in T007) and T009 reviews `consumer.ts` (written in T006), so they are sequential after Phase 3
- T010 and T011 are sequential (README before validation)

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (T001-T004)
2. Complete Phase 2: Foundational (T005)
3. Complete Phase 3: Consumer + Producer (T006-T007)
4. **STOP and VALIDATE**: `docker compose up` shows email summaries

### Incremental Delivery

1. Setup → directory structure and Docker config ready
2. Foundational → sample email data ready
3. User Story 1 → E2E demo works (MVP!)
4. User Story 2 → Continuous automated email flow
5. User Story 3 → Error handling verified
6. Polish → README and final validation

---

## Notes

- All files live under `examples/email-summary/` — no changes to the main package source
- The consumer imports from the package source (`../../src/`) via relative paths, not from `dist/`
- The monorepo root is bind-mounted into Docker containers so all imports resolve
- `npm install` at the repo root is a prerequisite before `docker compose up`
- The producer uses amqplib directly (not the adapter) since it only publishes, not consumes
- The `print_summary` tool is the key custom tool — its output is the visible result of the entire pipeline
