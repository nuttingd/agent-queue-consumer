# Research: Email Summary Example Project

## Decision 1: RabbitMQ Docker Image

- **Decision**: Use `rabbitmq:3-management`
- **Rationale**: Bundles the management UI at port 15672 (guest/guest), making it easy for developers to inspect queues during the demo. The `3` tag floats to latest 3.x. Default vhost `/` and guest credentials are pre-configured.
- **Alternatives considered**: `rabbitmq:3` (no management UI — harder to debug), `rabbitmq:3.13-management` (pinned — more deterministic but less conventional for demos)

## Decision 2: RabbitMQ Health Check

- **Decision**: Use `rabbitmq-diagnostics -q ping` with `start_period: 15s`
- **Rationale**: Officially recommended by RabbitMQ 3.8+ docs. Verifies the broker application is up and responding, not just that the port is listening. `-q` suppresses verbose output. `start_period` accounts for RabbitMQ's 10-15s cold boot time.
- **Alternatives considered**: `curl -f http://localhost:15672` (requires curl in image, not guaranteed), `rabbitmq-diagnostics check_port_connectivity` (less comprehensive)

## Decision 3: Node.js Container Strategy

- **Decision**: Use `tsx` directly with bind-mounted monorepo root; no multi-stage build
- **Rationale**: The example references `@nuttingd/agent-queue-consumer` via relative path from within the monorepo. Mounting the monorepo root and running with `tsx` avoids pre-building the parent package, `npm link` complexity, and multi-stage Dockerfile overhead. Developer runs `npm install` at the root before `docker-compose up`.
- **Alternatives considered**: Multi-stage Dockerfile building the package first (correct for production, heavy for demo), `ts-node` (slower, ESM configuration issues)

## Decision 4: Service Startup Ordering

- **Decision**: Use `depends_on` with `condition: service_healthy` in docker-compose
- **Rationale**: Ensures consumer and producer containers don't start until RabbitMQ's health check passes. This is a Compose Specification feature (v3.9+). `service_started` is insufficient — it only waits for the container process to launch.
- **Alternatives considered**: Application-level retry only (works but slower startup UX), custom wait-for scripts (unnecessary complexity)

## Decision 5: Connection Retry in Consumer

- **Decision**: Wrap `adapter.start()` in a retry loop with exponential backoff in the consumer entrypoint
- **Rationale**: `RabbitMqQueueAdapter.start()` calls `amqp.connect()` exactly once with no retry. Even with `depends_on: service_healthy`, there is a small race window between the health check passing and the AMQP port being fully ready. Application-level retry is standard practice for container-to-container communication.
- **Alternatives considered**: Relying solely on Docker health checks (fragile race condition), modifying the adapter itself (breaks adapter interface contract)

## Decision 6: Producer Publishing Strategy

- **Decision**: Use amqplib directly with `channel.assertQueue({ durable: true })` once at startup, then `channel.sendToQueue()` in a `setInterval` loop
- **Rationale**: `RabbitMqQueueAdapter.receive()` uses `channel.get()` and does NOT assert the queue, so the producer must create it. `assertQueue` is idempotent. `sendToQueue` publishes directly to a named queue via the default exchange. One persistent connection is cleaner than reconnecting per message at a 10-second interval.
- **Alternatives considered**: `channel.publish()` with a custom exchange (unnecessary for this demo), queue assertion in a separate setup script (extra complexity)

## Decision 7: Message Payload Format

- **Decision**: The producer publishes JSON matching the `TaskMessage` interface expected by `DefaultMessageHandler`
- **Rationale**: The default handler validates: `taskId` (string, required), `prompt` (string, required), `correlationMetadata` (object, defaults to `{}`), `contextMetadata` (object, optional), `systemPrompt` (string, optional). The email content (from, to, subject, body) should be embedded in the `prompt` field so the LLM can read it. `contextMetadata` can hold structured email fields for reference.
- **Alternatives considered**: Custom MessageHandler (unnecessary — default handler works fine if we format the prompt correctly)

## Decision 8: Sample Email Data

- **Decision**: Hardcode 5-6 diverse sample emails in the producer script, cycling through them
- **Rationale**: Provides variety without external dependencies. Emails should cover different topics (meeting request, project update, support ticket, newsletter, etc.) to demonstrate the agent producing varied summaries.
- **Alternatives considered**: Random generation with faker (adds dependency), single repeated email (boring demo), external email file (unnecessary complexity)

## Decision 9: Dockerfile Base Image

- **Decision**: Use `node:20-slim` as the base image for both producer and consumer
- **Rationale**: Matches the project's Node.js 18+ requirement. Slim variant minimizes image size. Both services share the same base, and tsx is installed via the monorepo's `node_modules`.
- **Alternatives considered**: `node:20-alpine` (missing some native dependencies that amqplib may need), `node:20` (full image — unnecessarily large)

## Decision 10: Queue Naming

- **Decision**: Use `email-tasks` as the queue name and `email-tasks-dlx` as the dead-letter exchange
- **Rationale**: Descriptive for the demo use case. The DLX allows dead-lettered messages to be inspected in the management UI.
- **Alternatives considered**: Generic names like `tasks` (less descriptive for the example)
