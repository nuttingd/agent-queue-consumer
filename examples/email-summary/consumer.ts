/**
 * Email Summary Consumer
 *
 * Consumes email messages from RabbitMQ, summarizes each email using an LLM agent,
 * and prints the summary to STDOUT via a custom `print_summary` tool.
 *
 * Usage (via docker-compose):
 *   docker compose up
 *
 * Standalone:
 *   ANTHROPIC_API_KEY=... RABBITMQ_URL=amqp://localhost:5672 npx tsx examples/email-summary/consumer.ts
 */

import { AgentQueueConsumer } from '../../src/index.js';
import { RabbitMqQueueAdapter } from '../../src/adapters/rabbitmq/index.js';
import type { ToolDefinition } from '../../src/types/index.js';
import { z } from 'zod';

const RABBITMQ_URL = process.env.RABBITMQ_URL ?? 'amqp://localhost:5672';
const QUEUE_NAME = 'email-tasks';
const DLX_EXCHANGE = 'email-tasks-dlx';

const printSummary: ToolDefinition = {
  name: 'print_summary',
  description: 'Print the email summary to the console. Call this with your final summary.',
  inputSchema: {
    summary: z.string().describe('A concise summary of the email in one paragraph (max 5 sentences)'),
  },
  handler: async (input: { summary: string }) => {
    console.log(`\n[print_summary] ${input.summary}\n`);
    return {
      content: [{ type: 'text' as const, text: 'Summary printed successfully.' }],
    };
  },
};

const adapter = new RabbitMqQueueAdapter({
  url: RABBITMQ_URL,
  queueName: QUEUE_NAME,
  deadLetterExchange: DLX_EXCHANGE,
});

async function connectWithRetry(maxRetries = 10, delayMs = 3000): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await adapter.start();
      console.log('[consumer] Connected to RabbitMQ');
      return;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempt === maxRetries) {
        throw new Error(`Failed to connect after ${maxRetries} attempts: ${message}`);
      }
      console.warn(`[consumer] RabbitMQ not ready (attempt ${attempt}/${maxRetries}), retrying in ${delayMs}ms...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  tools: [printSummary],
  systemPrompt:
    'You are an email summarization assistant. ' +
    'When given an email, summarize it into a single paragraph of at most 5 sentences. ' +
    'Focus on the key points, action items, and important details. ' +
    'Then call the print_summary tool with your summary. ' +
    'After that, call mark_task_completed with the summary as the result.',
  concurrency: 1,
  maxRetries: 3,
});

async function main(): Promise<void> {
  await connectWithRetry();
  console.log('[consumer] Waiting for messages...');
  await consumer.start();
}

async function shutdown(): Promise<void> {
  console.log('[consumer] Shutting down...');
  await consumer.stop();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  console.error('[consumer] Fatal error:', err);
  process.exit(1);
});
