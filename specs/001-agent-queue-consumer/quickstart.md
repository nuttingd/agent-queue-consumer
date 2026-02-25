# Quickstart: Agent Queue Consumer

## Minimal Example (< 30 lines)

```typescript
import { AgentQueueConsumer } from 'agent-queue-consumer';
import { SqsQueueAdapter } from 'agent-queue-consumer/sqs';
import { z } from 'zod';

const consumer = new AgentQueueConsumer({
  queueAdapter: new SqsQueueAdapter({
    queueUrl: process.env.TASK_QUEUE_URL!,
    region: 'us-east-1',
  }),
  systemPrompt: 'You are a helpful assistant that processes tasks.',
  tools: [
    {
      name: 'lookup_customer',
      description: 'Look up a customer by ID. Returns customer name, email, and account status. Use this when the task requires customer information.',
      inputSchema: z.object({ customerId: z.string() }),
      handler: async ({ customerId }) => ({
        content: [{ type: 'text', text: JSON.stringify(await db.getCustomer(customerId)) }],
      }),
    },
  ],
});

consumer.start();
```

## With Result Handler and Correlation Metadata

```typescript
import { AgentQueueConsumer, ResponseQueueResultHandler } from 'agent-queue-consumer';
import { SqsQueueAdapter } from 'agent-queue-consumer/sqs';

const consumer = new AgentQueueConsumer({
  queueAdapter: new SqsQueueAdapter({
    queueUrl: process.env.TASK_QUEUE_URL!,
    region: 'us-east-1',
  }),

  // Results published to an output queue with correlation metadata for correlation
  resultHandler: new ResponseQueueResultHandler({
    queueAdapter: new SqsQueueAdapter({
      queueUrl: process.env.RESULT_QUEUE_URL!,
      region: 'us-east-1',
    }),
  }),

  systemPrompt: 'Process the task and call mark_task_completed with your result.',
  concurrency: 5,
  maxRetries: 3,
  taskTimeout: 120_000,
});

consumer.start();

// Graceful shutdown
process.on('SIGTERM', () => consumer.stop());
```

## Expected Message Format (Default Handler)

```json
{
  "taskId": "task-abc-123",
  "prompt": "Summarize the following customer feedback: ...",
  "contextMetadata": {
    "customerTier": "premium"
  },
  "correlationMetadata": {
    "correlationId": "corr-xyz-789",
    "callbackUrl": "https://api.example.com/tasks/task-abc-123/result",
    "originatingService": "feedback-processor"
  }
}
```

- `taskId` and `prompt` are required
- `correlationMetadata` is never sent to the LLM — used only for result routing
- `contextMetadata` is available to the LLM as part of the conversation context

## Custom Message Handler

```typescript
import { AgentQueueConsumer, MessageHandler, QueueMessage, TaskMessage } from 'agent-queue-consumer';

const customHandler: MessageHandler = {
  async parse(message: QueueMessage): Promise<TaskMessage> {
    const raw = JSON.parse(message.body);
    return {
      taskId: raw.id,
      prompt: `Process this order: ${JSON.stringify(raw.orderDetails)}`,
      correlationMetadata: {
        orderId: raw.id,
        callbackQueue: raw.replyTo,
      },
      systemPrompt: 'You are an order processing agent.',
    };
  },
};

const consumer = new AgentQueueConsumer({
  queueAdapter: sqsAdapter,
  messageHandler: customHandler,
  tools: [/* order-specific tools */],
});
```

## Testing Your Consumer

```typescript
import { describe } from 'vitest';
import { describeQueueAdapter, InMemoryQueueAdapter } from 'agent-queue-consumer/testing';

// Validate your custom adapter against the contract
describeQueueAdapter({
  createInstance: () => new InMemoryQueueAdapter(),
});

// Integration test with fakes
import { RecordingResultHandler, StubMessageHandler } from 'agent-queue-consumer/testing';

describe('my consumer', () => {
  it('processes a task end to end', async () => {
    const queue = new InMemoryQueueAdapter();
    const results = new RecordingResultHandler();

    const consumer = new AgentQueueConsumer({
      queueAdapter: queue,
      resultHandler: results,
    });

    await queue.enqueue({ taskId: 'test-1', prompt: 'Say hello' });
    await consumer.start();
    // ... assert results.handled contains the expected result
  });
});
```
