# Implementation Plan: Agent Queue Consumer

**Branch**: `001-agent-queue-consumer` | **Date**: 2026-02-22 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/001-agent-queue-consumer/spec.md`

## Summary

Build a generic, pluggable agent queue consumer package in TypeScript. The consumer polls messages from a queue (via an adapter interface), processes each as an isolated LLM task using the Claude Agent SDK, and delivers results through a pluggable result handler with correlation metadata separation (LLM never sees routing data). Ships with built-in "mark task completed" / "mark task failed" tools, a default message handler, a response-queue result handler, an SQS adapter, and a comprehensive test suite (unit + integration + contract).

## Technical Context

**Language/Version**: TypeScript 5.x, targeting ES2022, Node.js 18+
**Primary Dependencies**: `@anthropic-ai/claude-agent-sdk`, `zod`, `@aws-sdk/client-sqs` (optional peer dep)
**Storage**: N/A — stateless consumer, queue is the persistence layer
**Testing**: Vitest (unit + integration + contract tests)
**Target Platform**: Node.js 18+ (Linux/macOS server, container)
**Project Type**: Library/package (npm-publishable, used as a base for task-specific consumers)
**Performance Goals**: Near-linear throughput scaling with concurrency (5x concurrency ≈ 5x throughput)
**Constraints**: Per-task isolation (no LLM context leakage), correlation metadata never exposed to LLM
**Scale/Scope**: Single package, ~15–20 source files, ~30 test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

No constitution file found — no gates to evaluate. Proceeding.

**Post-Phase 1 re-check**: Design uses a single project structure with clean interface separation. No unnecessary abstractions — each interface (QueueAdapter, MessageHandler, ResultHandler, ToolDefinition) maps directly to a spec requirement. No violations.

## Project Structure

### Documentation (this feature)

```text
specs/001-agent-queue-consumer/
├── plan.md              # This file
├── research.md          # Phase 0 output — technology decisions
├── data-model.md        # Phase 1 output — entities, interfaces, state machine
├── quickstart.md        # Phase 1 output — usage examples
├── contracts/           # Phase 1 output — behavioral contracts
│   ├── queue-adapter.md
│   ├── message-handler.md
│   ├── result-handler.md
│   └── tool-definition.md
└── tasks.md             # Phase 2 output (/speckit.tasks command)
```

### Source Code (repository root)

```text
src/
├── index.ts                          # Main package export
├── types/
│   ├── index.ts                      # Re-exports all types
│   ├── queue-adapter.ts              # QueueAdapter interface
│   ├── queue-message.ts              # QueueMessage type
│   ├── message-handler.ts            # MessageHandler interface
│   ├── result-handler.ts             # ResultHandler interface
│   ├── task-message.ts               # TaskMessage type (with trust boundary)
│   ├── task-result.ts                # TaskResult type
│   ├── tool-definition.ts            # ToolDefinition interface
│   └── consumer-config.ts            # ConsumerConfig type
├── core/
│   ├── consumer.ts                   # AgentQueueConsumer — main orchestrator
│   ├── task-processor.ts             # Single-task LLM conversation manager
│   ├── visibility-heartbeat.ts       # Per-message heartbeat timer
│   └── concurrency-manager.ts        # Semaphore-based concurrency control
├── tools/
│   ├── mark-task-completed.ts        # Built-in completion tool
│   └── mark-task-failed.ts           # Built-in failure tool
├── handlers/
│   ├── default-message-handler.ts    # Default JSON message parser
│   ├── response-queue-result-handler.ts  # Built-in output queue handler
│   └── logging-result-handler.ts     # Default log-only result handler
├── adapters/
│   └── sqs/
│       ├── index.ts                  # SQS adapter export
│       └── sqs-queue-adapter.ts      # SQS implementation of QueueAdapter
└── testing/
    ├── index.ts                      # Testing subpath export
    ├── contract/
    │   ├── queue-adapter.contract-tests.ts
    │   ├── message-handler.contract-tests.ts
    │   └── result-handler.contract-tests.ts
    ├── fakes/
    │   ├── in-memory-queue-adapter.ts
    │   ├── recording-result-handler.ts
    │   └── stub-message-handler.ts
    └── helpers/
        └── test-message-factory.ts   # Helper to create test TaskMessages/QueueMessages

tests/
├── unit/
│   ├── core/
│   │   ├── consumer.test.ts
│   │   ├── task-processor.test.ts
│   │   ├── visibility-heartbeat.test.ts
│   │   └── concurrency-manager.test.ts
│   ├── tools/
│   │   ├── mark-task-completed.test.ts
│   │   └── mark-task-failed.test.ts
│   └── handlers/
│       ├── default-message-handler.test.ts
│       ├── response-queue-result-handler.test.ts
│       └── logging-result-handler.test.ts
├── integration/
│   ├── task-lifecycle.integration.test.ts
│   ├── concurrency.integration.test.ts
│   ├── error-handling.integration.test.ts
│   └── correlation-metadata-isolation.integration.test.ts
└── contract/
    ├── in-memory-queue-adapter.contract.test.ts
    ├── default-message-handler.contract.test.ts
    └── response-queue-result-handler.contract.test.ts
```

**Structure Decision**: Single project (library package). The `src/testing/` directory is exported via a `./testing` subpath in `package.json` so consumers can import contract test suites and fakes. The SQS adapter is exported via `./sqs` subpath and declares `@aws-sdk/client-sqs` as an optional peer dependency.

**Package exports**:
```json
{
  ".": "./dist/index.js",
  "./sqs": "./dist/adapters/sqs/index.js",
  "./testing": "./dist/testing/index.js"
}
```

## Complexity Tracking

No constitution violations to justify — design follows the simplest structure that satisfies all spec requirements.
