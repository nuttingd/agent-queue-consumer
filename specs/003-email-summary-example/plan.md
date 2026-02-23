# Implementation Plan: Email Summary Example Project

**Branch**: `003-email-summary-example` | **Date**: 2026-02-22 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/003-email-summary-example/spec.md`

## Summary

Create a self-contained example project in `examples/email-summary/` demonstrating the agent-queue-consumer package end-to-end. Uses Docker Compose to orchestrate RabbitMQ, a producer that publishes sample email messages, and a consumer that summarizes each email via an LLM agent and prints the result to STDOUT using a custom `print_summary` tool. The example is fully local — no cloud infrastructure required.

## Technical Context

**Language/Version**: TypeScript 5.x, Node.js 20 (via `node:20-slim` Docker image)
**Primary Dependencies**: `@nuttingd/agent-queue-consumer` (local), `amqplib` (producer), `tsx` (runtime), `zod` (tool schemas)
**Storage**: N/A (RabbitMQ as transient message broker only)
**Testing**: Manual E2E via `docker compose up`; verify STDOUT output
**Target Platform**: Docker Compose on developer machines (macOS/Linux)
**Project Type**: Example/demo project within a library monorepo
**Performance Goals**: N/A (demo)
**Constraints**: Must work with a single `docker compose up` command; API key via environment variable
**Scale/Scope**: 3 containers, ~5 source files, ~200 lines of application code

## Constitution Check

*No constitution file found — no gates to evaluate.*

## Project Structure

### Documentation (this feature)

```text
specs/003-email-summary-example/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── message-format.md
└── tasks.md
```

### Source Code (repository root)

```text
examples/email-summary/
├── docker-compose.yml          # Orchestrates rabbitmq, producer, consumer
├── Dockerfile                  # Shared Node.js image (node:20-slim + tsx)
├── consumer.ts                 # AgentQueueConsumer with RabbitMqQueueAdapter + print_summary tool
├── producer.ts                 # Publishes sample emails to RabbitMQ every 10 seconds
├── sample-emails.ts            # Array of 5-6 realistic sample email objects
├── .env.example                # Template showing required ANTHROPIC_API_KEY
└── README.md                   # Setup instructions, prerequisites, expected output
```

**Structure Decision**: Single flat directory under `examples/email-summary/`. No nested `src/` — these are short scripts, not a full application. Both producer and consumer share one Dockerfile since they use the same Node.js + tsx runtime. The monorepo root is bind-mounted into the container so imports resolve naturally.

## Complexity Tracking

No complexity violations — this is a straightforward example project with 3 Docker services and ~5 source files.
