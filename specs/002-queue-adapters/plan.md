# Implementation Plan: Additional Queue Adapters

**Branch**: `002-queue-adapters` | **Date**: 2026-02-22 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/002-queue-adapters/spec.md`

## Summary

Add four new QueueAdapter implementations — RabbitMQ (amqplib), BullMQ, GCP Pub/Sub, and Azure Service Bus — each following the established SQS adapter pattern. Each adapter maps its queue system's native API to the existing QueueAdapter interface, is published via a dedicated subpath export, declares its SDK as an optional peer dependency, and passes the existing 9-test contract suite.

## Technical Context

**Language/Version**: TypeScript 5.x, targeting ES2022, Node.js 18+
**Primary Dependencies**: `amqplib` ^0.10, `bullmq` ^5.0, `@google-cloud/pubsub` ^4.0, `@azure/service-bus` ^7.9 (all optional peer deps)
**Storage**: N/A (queue adapters are stateless wrappers)
**Testing**: Vitest (unit + contract tests with mocked SDK clients)
**Target Platform**: Node.js 18+
**Project Type**: Library (npm package)
**Performance Goals**: Bounded by underlying SDK performance; no additional targets
**Constraints**: Each adapter must be tree-shakeable via subpath exports; no cross-adapter imports
**Scale/Scope**: 4 new adapter classes, ~4 new test files, package.json + tsup config updates

## Constitution Check

*No constitution file exists. Gate passes by default.*

**Post-design re-check**: Design adds 4 adapters following the identical pattern as the existing SQS adapter. No new abstractions, no interface changes, no architectural divergence.

## Project Structure

### Documentation (this feature)

```text
specs/002-queue-adapters/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── queue-adapter-implementations.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── adapters/
│   ├── sqs/                        # Existing (unchanged)
│   │   ├── index.ts
│   │   └── sqs-queue-adapter.ts
│   ├── rabbitmq/                   # New
│   │   ├── index.ts
│   │   └── rabbitmq-queue-adapter.ts
│   ├── bullmq/                     # New
│   │   ├── index.ts
│   │   └── bullmq-queue-adapter.ts
│   ├── gcp-pubsub/                 # New
│   │   ├── index.ts
│   │   └── pubsub-queue-adapter.ts
│   └── azure-service-bus/          # New
│       ├── index.ts
│       └── service-bus-queue-adapter.ts

tests/
├── unit/
│   └── adapters/
│       ├── rabbitmq-queue-adapter.test.ts
│       ├── bullmq-queue-adapter.test.ts
│       ├── pubsub-queue-adapter.test.ts
│       └── service-bus-queue-adapter.test.ts
├── contract/
│   ├── rabbitmq-queue-adapter.contract.test.ts
│   ├── bullmq-queue-adapter.contract.test.ts
│   ├── pubsub-queue-adapter.contract.test.ts
│   └── service-bus-queue-adapter.contract.test.ts
└── integration/                    # Existing (unchanged)
```

**Structure Decision**: Follows the existing `src/adapters/<name>/` convention established by the SQS adapter. Each adapter gets its own directory with a barrel `index.ts` and implementation file. Unit tests go in `tests/unit/adapters/`, contract tests in `tests/contract/`.
