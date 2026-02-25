# agent-queue-consumer

Generic, pluggable queue consumer that processes tasks via LLM agents. Poll a queue, run each message through an isolated LLM conversation with custom tools, and deliver results — all with configurable concurrency, retries, and graceful shutdown. Supports Claude (default) and any OpenAI-compatible backend.

## Quick Start

```typescript
import { AgentQueueConsumer } from 'agent-queue-consumer';
import { SqsQueueAdapter } from 'agent-queue-consumer/sqs';
import { z } from 'zod';

const consumer = new AgentQueueConsumer({
  queueAdapter: new SqsQueueAdapter({
    queueUrl: process.env.TASK_QUEUE_URL!,
    region: 'us-east-1',
  }),
  systemPrompt: 'You are a helpful assistant. Call mark_task_completed when done.',
  tools: [
    {
      name: 'lookup_customer',
      description: 'Look up a customer by ID',
      inputSchema: { customerId: z.string() },
      handler: async ({ customerId }) => ({
        content: [{ type: 'text', text: JSON.stringify(await getCustomer(customerId)) }],
      }),
    },
  ],
  concurrency: 5,
  maxRetries: 3,
  taskTimeout: 120_000,
});

consumer.start();
process.on('SIGTERM', () => consumer.stop());
```

## How It Works

1. **Poll** — The consumer receives messages from a `QueueAdapter`
2. **Parse** — A `MessageHandler` extracts `TaskMessage` fields from the raw message
3. **Process** — Each task runs as an isolated LLM conversation with two built-in tools (`mark_task_completed`, `mark_task_failed`) plus any custom tools you register
4. **Deliver** — A `ResultHandler` receives the `TaskResult` paired with correlation metadata for downstream routing
5. **Acknowledge** — Successfully processed messages are removed from the queue; failures retry up to `maxRetries` before dead-lettering

## Message Format

The default message handler expects JSON:

```json
{
  "taskId": "task-abc-123",
  "prompt": "Summarize this customer feedback: ...",
  "contextMetadata": { "customerTier": "premium" },
  "correlationMetadata": { "correlationId": "corr-xyz", "callbackUrl": "https://..." },
  "systemPrompt": "Optional per-message system prompt override"
}
```

| Field | Required | LLM Visible | Description |
|-------|----------|-------------|-------------|
| `taskId` | Yes | No | Unique task identifier |
| `prompt` | Yes | Yes | The task instruction sent to the LLM |
| `contextMetadata` | No | Yes | Additional context appended to the prompt |
| `correlationMetadata` | No | Never | Routing/correlation data for result delivery — never exposed to the LLM |
| `systemPrompt` | No | Yes | Per-message system prompt override |

## Agent Backends

The consumer supports pluggable LLM backends. Both provide identical tool calling parity.

### Claude (Default)

No configuration needed — the consumer uses Claude by default. Requires `@anthropic-ai/claude-agent-sdk` as a peer dependency.

```typescript
const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  tools: [myTool],
  systemPrompt: 'You are a helpful assistant.',
  // No agentBackend specified — defaults to Claude
});
```

### OpenAI-Compatible

Use any OpenAI-compatible LLM (OpenAI, Azure OpenAI, local models via vLLM/Ollama, etc.). Requires `openai` as a peer dependency.

```typescript
import { OpenAiAgentBackend } from '@nuttingd/agent-queue-consumer';

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  agentBackend: new OpenAiAgentBackend({
    apiKey: process.env.OPENAI_API_KEY!,
    model: 'gpt-4o',
  }),
  tools: [myTool],
  systemPrompt: 'You are a helpful assistant.',
});
```

### Custom Base URL

Point the OpenAI backend at any OpenAI-compatible endpoint:

```typescript
new OpenAiAgentBackend({
  apiKey: 'local-key',
  model: 'llama-3.1-70b',
  baseURL: 'http://localhost:8000/v1',
});
```

### Custom Backend

Implement the `AgentBackend` interface for any LLM:

```typescript
import type { AgentBackend } from '@nuttingd/agent-queue-consumer';

class MyCustomBackend implements AgentBackend {
  async processTask(task, tools, options) {
    // Your LLM conversation loop here
  }
}
```

## Configuration

```typescript
interface ConsumerConfig {
  queueAdapter: QueueAdapter;       // Required — where to read messages
  agentBackend?: AgentBackend;      // LLM backend (default: Claude)
  messageHandler?: MessageHandler;  // Default: DefaultMessageHandler (JSON parser)
  resultHandler?: ResultHandler;    // Default: LoggingResultHandler (console.log)
  tools?: ToolDefinition[];         // Custom tools available to the LLM
  systemPrompt?: string;            // Default system prompt for all tasks
  model?: string;                   // LLM model to use
  concurrency?: number;             // Max parallel tasks (default: 1)
  maxRetries?: number;              // Retry limit before dead-letter (default: 3)
  taskTimeout?: number;             // Per-task timeout in ms
  heartbeatInterval?: number;       // Visibility heartbeat interval in ms (default: 15000)
  shutdownTimeout?: number;         // Graceful shutdown timeout in ms (default: 30000)
}
```

## Pluggable Interfaces

### QueueAdapter

Abstracts queue operations. Ships with adapters for SQS, RabbitMQ, BullMQ, GCP Pub/Sub, and Azure Service Bus. You can also implement your own.

```typescript
interface QueueAdapter {
  receive(maxMessages: number): Promise<QueueMessage[]>;
  acknowledge(message: QueueMessage): Promise<void>;
  reject(message: QueueMessage): Promise<void>;
  extendVisibility(message: QueueMessage, seconds: number): Promise<void>;
  deadLetter(message: QueueMessage, reason: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}
```

### MessageHandler

Transforms raw queue messages into `TaskMessage`. Implement for custom message formats.

```typescript
interface MessageHandler {
  parse(message: QueueMessage): Promise<TaskMessage>;
}
```

### ResultHandler

Receives task results paired with correlation metadata. Ships with `LoggingResultHandler` and `ResponseQueueResultHandler`.

```typescript
interface ResultHandler {
  handle(result: TaskResult, correlationMetadata: Record<string, unknown>): Promise<void>;
}
```

### Custom Tools

Register tools that the LLM can invoke during task processing. Errors in tool handlers are caught and surfaced to the LLM as error responses.

```typescript
interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: ZodRawShape;
  handler: (input: any) => Promise<ToolResult>;
}
```

## Queue Adapters

Each adapter is a separate subpath export with its own optional peer dependency.

| Adapter | Import Path | Peer Dependency |
|---------|-------------|-----------------|
| **AWS SQS** | `@nuttingd/agent-queue-consumer/sqs` | `@aws-sdk/client-sqs` |
| **RabbitMQ** | `@nuttingd/agent-queue-consumer/rabbitmq` | `amqplib` |
| **BullMQ** | `@nuttingd/agent-queue-consumer/bullmq` | `bullmq` |
| **GCP Pub/Sub** | `@nuttingd/agent-queue-consumer/gcp-pubsub` | `@google-cloud/pubsub` |
| **Azure Service Bus** | `@nuttingd/agent-queue-consumer/azure-service-bus` | `@azure/service-bus` |

### RabbitMQ

```typescript
import { RabbitMqQueueAdapter } from '@nuttingd/agent-queue-consumer/rabbitmq';

const adapter = new RabbitMqQueueAdapter({
  url: 'amqp://localhost',
  queueName: 'tasks',
  deadLetterExchange: 'dlx',
});
```

### BullMQ

```typescript
import { BullMqQueueAdapter } from '@nuttingd/agent-queue-consumer/bullmq';

const adapter = new BullMqQueueAdapter({
  queueName: 'tasks',
  connection: { host: 'localhost', port: 6379 },
  deadLetterQueueName: 'tasks-dlq',
});
```

### GCP Pub/Sub

```typescript
import { PubSubQueueAdapter } from '@nuttingd/agent-queue-consumer/gcp-pubsub';

const adapter = new PubSubQueueAdapter({
  projectId: 'my-project',
  subscriptionName: 'task-subscription',
  deadLetterTopicName: 'task-dlt',
});
```

### Azure Service Bus

```typescript
import { ServiceBusQueueAdapter } from '@nuttingd/agent-queue-consumer/azure-service-bus';

const adapter = new ServiceBusQueueAdapter({
  connectionString: process.env.SERVICE_BUS_CONNECTION_STRING!,
  queueName: 'tasks',
});
```

## Package Exports

| Path | Contents |
|------|----------|
| `@nuttingd/agent-queue-consumer` | Core consumer, types, handlers, tools |
| `@nuttingd/agent-queue-consumer/sqs` | `SqsQueueAdapter` (requires `@aws-sdk/client-sqs`) |
| `@nuttingd/agent-queue-consumer/rabbitmq` | `RabbitMqQueueAdapter` (requires `amqplib`) |
| `@nuttingd/agent-queue-consumer/bullmq` | `BullMqQueueAdapter` (requires `bullmq`) |
| `@nuttingd/agent-queue-consumer/gcp-pubsub` | `PubSubQueueAdapter` (requires `@google-cloud/pubsub`) |
| `@nuttingd/agent-queue-consumer/azure-service-bus` | `ServiceBusQueueAdapter` (requires `@azure/service-bus`) |
| `@nuttingd/agent-queue-consumer/openai-backend` | `OpenAiAgentBackend` (requires `openai`) |
| `@nuttingd/agent-queue-consumer/testing` | Fakes, helpers, and contract test suites |

## Testing Your Adapters

The package exports reusable contract test suites to validate custom adapter implementations:

```typescript
import { describeQueueAdapter, InMemoryQueueAdapter } from 'agent-queue-consumer/testing';

describeQueueAdapter({
  createInstance: () => new MyCustomQueueAdapter(),
  enqueueMessage: async (body) => { /* enqueue into your adapter */ },
});
```

Available suites: `describeQueueAdapter`, `describeMessageHandler`, `describeResultHandler`.

## Development

```bash
npm install
npm test              # Run all tests (unit + integration + contract)
npm run test:unit     # Unit tests only
npm run test:integration  # Integration tests only
npm run test:contract # Contract tests only
npm run lint          # ESLint
npm run build         # Build with tsup
```

## License

MIT
