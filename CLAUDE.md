# agent-queue-consumer Development Guidelines

Auto-generated from all feature plans. Last updated: 2026-02-22

## Active Technologies
- TypeScript 5.x, targeting ES2022, Node.js 18+ + `amqplib` ^0.10, `bullmq` ^5.0, `@google-cloud/pubsub` ^4.0, `@azure/service-bus` ^7.9 (all optional peer deps) (002-queue-adapters)
- N/A (queue adapters are stateless wrappers) (002-queue-adapters)
- TypeScript 5.x, Node.js 20 (via `node:20-slim` Docker image) + `@nuttingd/agent-queue-consumer` (local), `amqplib` (producer), `tsx` (runtime), `zod` (tool schemas) (003-email-summary-example)
- N/A (RabbitMQ as transient message broker only) (003-email-summary-example)
- TypeScript 5.x, targeting ES2022, Node.js 18+ + `openai` (new, optional peer dep), `@anthropic-ai/claude-agent-sdk` (existing), `zod` v4 (existing, used for `z.toJSONSchema()`) (004-openai-agent-backend)

- TypeScript 5.x, targeting ES2022, Node.js 18+ + `@anthropic-ai/claude-agent-sdk`, `zod`, `@aws-sdk/client-sqs` (optional peer dep) (001-agent-queue-consumer)

## Project Structure

```text
src/
tests/
```

## Commands

npm test && npm run lint

## Code Style

TypeScript 5.x, targeting ES2022, Node.js 18+: Follow standard conventions

## Recent Changes
- 004-openai-agent-backend: Added TypeScript 5.x, targeting ES2022, Node.js 18+ + `openai` (new, optional peer dep), `@anthropic-ai/claude-agent-sdk` (existing), `zod` v4 (existing, used for `z.toJSONSchema()`)
- 003-email-summary-example: Added TypeScript 5.x, Node.js 20 (via `node:20-slim` Docker image) + `@nuttingd/agent-queue-consumer` (local), `amqplib` (producer), `tsx` (runtime), `zod` (tool schemas)
- 002-queue-adapters: Added TypeScript 5.x, targeting ES2022, Node.js 18+ + `amqplib` ^0.10, `bullmq` ^5.0, `@google-cloud/pubsub` ^4.0, `@azure/service-bus` ^7.9 (all optional peer deps)


<!-- MANUAL ADDITIONS START -->
<!-- MANUAL ADDITIONS END -->
