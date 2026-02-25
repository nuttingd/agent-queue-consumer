/**
 * Email Producer
 *
 * Publishes sample email messages to RabbitMQ every 10 seconds.
 * Each message is formatted as a TaskMessage for the agent-queue-consumer.
 *
 * Usage (via docker-compose):
 *   docker compose up
 *
 * Standalone:
 *   RABBITMQ_URL=amqp://localhost:5672 npx tsx examples/email-summary/producer.ts
 */

import * as amqp from 'amqplib';
import { sampleEmails } from './sample-emails.js';

const RABBITMQ_URL = process.env.RABBITMQ_URL ?? 'amqp://localhost:5672';
const QUEUE_NAME = 'email-tasks';
const PUBLISH_INTERVAL_MS = 10_000;

async function connectWithRetry(maxRetries = 10, delayMs = 3000): Promise<amqp.ChannelModel> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const connection = await amqp.connect(RABBITMQ_URL);
      console.log('[producer] Connected to RabbitMQ');
      return connection;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (attempt === maxRetries) {
        throw new Error(`Failed to connect after ${maxRetries} attempts: ${message}`);
      }
      console.warn(`[producer] RabbitMQ not ready (attempt ${attempt}/${maxRetries}), retrying in ${delayMs}ms...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error('Unreachable');
}

function formatEmailPrompt(email: (typeof sampleEmails)[number]): string {
  return `Summarize the following email:\n\nFrom: ${email.from}\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.body}`;
}

async function main(): Promise<void> {
  const connection = await connectWithRetry();
  const channel = await connection.createChannel();

  await channel.assertQueue(QUEUE_NAME, { durable: true });

  let sequence = 0;
  let batch = 1;

  function publish(): void {
    const emailIndex = sequence % sampleEmails.length;
    const email = sampleEmails[emailIndex];
    sequence++;

    if (emailIndex === 0 && sequence > 1) {
      batch++;
    }

    const taskId = batch === 1 ? `email-${sequence}` : `email-${emailIndex + 1}-batch-${batch}`;

    const payload = JSON.stringify({
      taskId,
      prompt: formatEmailPrompt(email),
      correlationMetadata: {},
    });

    channel.sendToQueue(QUEUE_NAME, Buffer.from(payload), {
      persistent: true,
      messageId: taskId,
      contentType: 'application/json',
    });

    console.log(`[producer] Sent ${taskId}: "${email.subject}"`);
  }

  // Publish the first message immediately
  publish();

  // Then publish every PUBLISH_INTERVAL_MS
  const timer = setInterval(publish, PUBLISH_INTERVAL_MS);

  async function shutdown(): Promise<void> {
    console.log('[producer] Shutting down...');
    clearInterval(timer);
    try {
      await channel.close();
      await connection.close();
    } catch {
      // ignore close errors during shutdown
    }
    process.exit(0);
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[producer] Fatal error:', err);
  process.exit(1);
});
