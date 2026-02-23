# Quickstart: OpenAI-Compatible Agent Backend

## Scenario 1: Use OpenAI GPT to Process Tasks

```typescript
import { AgentQueueConsumer, OpenAiAgentBackend } from '@nuttingd/agent-queue-consumer';
import { SqsQueueAdapter } from '@nuttingd/agent-queue-consumer/sqs';

const consumer = new AgentQueueConsumer({
  queueAdapter: new SqsQueueAdapter({ queueUrl: '...' }),
  agentBackend: new OpenAiAgentBackend({
    apiKey: process.env.OPENAI_API_KEY,
    model: 'gpt-4o',
  }),
  tools: [myCustomTool],
  systemPrompt: 'You are a helpful assistant.',
});

await consumer.start();
```

**Expected**: Tasks from the queue are processed by GPT-4o with full tool calling support.

## Scenario 2: Use Claude (Default — No Changes Needed)

```typescript
import { AgentQueueConsumer } from '@nuttingd/agent-queue-consumer';

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  tools: [myCustomTool],
  systemPrompt: 'You are a helpful assistant.',
  // No agentBackend specified — defaults to Claude
});

await consumer.start();
```

**Expected**: Identical behavior to before this feature was added. Full backward compatibility.

## Scenario 3: Use a Self-Hosted OpenAI-Compatible Provider

```typescript
import { AgentQueueConsumer, OpenAiAgentBackend } from '@nuttingd/agent-queue-consumer';

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  agentBackend: new OpenAiAgentBackend({
    apiKey: 'local-key',
    model: 'llama-3.1-70b',
    baseURL: 'http://localhost:8000/v1',
  }),
  tools: [myCustomTool],
  systemPrompt: 'You are a helpful assistant.',
});

await consumer.start();
```

**Expected**: Requests go to `http://localhost:8000/v1/chat/completions` instead of OpenAI's API.

## Scenario 4: Multi-Turn Tool Calling

Given a task with prompt "Summarize this email and print the summary", and tools `print_summary` + built-in `mark_task_completed`:

1. LLM receives the prompt + system prompt
2. LLM calls `print_summary` with the summary text
3. Backend executes the tool handler, sends result back to LLM
4. LLM calls `mark_task_completed` with the summary as the result
5. Backend returns `{ status: 'completed', result: '...' }`

**Expected**: Both Claude and OpenAI backends produce the same outcome for this flow.

## Scenario 5: Error Handling Parity

Given a malformed JSON message in the queue:
- Message handler parse fails → dead-lettered (no backend involved)

Given a valid task but the LLM API is down:
- Backend throws → consumer retries → eventually dead-letters

Given a valid task but the LLM never calls a completion tool:
- Backend reaches maxTurns (50) → returns `{ status: 'failed', reason: 'LLM conversation ended without calling a completion tool' }`

**Expected**: Error handling is identical regardless of backend choice.
