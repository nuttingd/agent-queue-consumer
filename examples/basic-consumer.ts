/**
 * Basic Consumer Example
 *
 * Demonstrates a minimal agent-queue-consumer setup with:
 * - SQS queue adapter for input
 * - Custom tool (lookup_customer)
 * - Response queue result handler for output
 * - Graceful shutdown on SIGTERM
 *
 * Usage:
 *   TASK_QUEUE_URL=... RESULT_QUEUE_URL=... npx tsx examples/basic-consumer.ts
 */

import { AgentQueueConsumer, ResponseQueueResultHandler } from '../src/index.js';
import { SqsQueueAdapter } from '../src/adapters/sqs/index.js';
import type { ToolDefinition } from '../src/types/index.js';
import { z } from 'zod';

// Custom tool that the LLM can invoke during task processing
const lookupCustomer: ToolDefinition = {
  name: 'lookup_customer',
  description: 'Look up a customer by ID. Returns customer name and email.',
  inputSchema: { customerId: z.string().describe('The customer ID to look up') },
  handler: async (args: { customerId: string }) => {
    // In production, this would query a database
    const customer = { id: args.customerId, name: 'Jane Doe', email: 'jane@example.com' };
    return { content: [{ type: 'text' as const, text: JSON.stringify(customer) }] };
  },
};

// SQS adapter for the input task queue
const inputQueue = new SqsQueueAdapter({
  queueUrl: process.env.TASK_QUEUE_URL!,
  region: process.env.AWS_REGION ?? 'us-east-1',
});

// SQS adapter for the output result queue
const outputQueue = new SqsQueueAdapter({
  queueUrl: process.env.RESULT_QUEUE_URL!,
  region: process.env.AWS_REGION ?? 'us-east-1',
});

// Result handler that sends serialized results to the output queue
const resultHandler = new ResponseQueueResultHandler(async (body: string) => {
  await outputQueue.start();
  // In a real app you would call a send method; here we log to show the payload shape
  console.log('Result payload:', body);
});

const consumer = new AgentQueueConsumer({
  queueAdapter: inputQueue,
  resultHandler,
  tools: [lookupCustomer],
  systemPrompt:
    'You are a customer service agent. Use the lookup_customer tool when asked about a customer. ' +
    'Always call mark_task_completed with your final response when done.',
  concurrency: 3,
  maxRetries: 3,
  taskTimeout: 120_000,
});

consumer.start().catch(console.error);

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('Received SIGTERM, shutting down...');
  await consumer.stop();
  process.exit(0);
});
