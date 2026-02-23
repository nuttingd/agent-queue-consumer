# Quickstart: Additional Queue Adapters

**Branch**: `002-queue-adapters` | **Date**: 2026-02-22

## Installation

Install the base package plus whichever adapter SDK(s) you need:

```bash
# RabbitMQ
npm install @nuttingd/agent-queue-consumer amqplib
npm install -D @types/amqplib

# BullMQ (Redis)
npm install @nuttingd/agent-queue-consumer bullmq

# Google Cloud Pub/Sub
npm install @nuttingd/agent-queue-consumer @google-cloud/pubsub

# Azure Service Bus
npm install @nuttingd/agent-queue-consumer @azure/service-bus
```

## RabbitMQ

```typescript
import { AgentQueueConsumer } from '@nuttingd/agent-queue-consumer';
import { RabbitMqQueueAdapter } from '@nuttingd/agent-queue-consumer/rabbitmq';

const adapter = new RabbitMqQueueAdapter({
  url: 'amqp://guest:guest@localhost:5672',
  queueName: 'tasks',
  deadLetterExchange: 'tasks.dlx',
});

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  model: 'claude-sonnet-4-6',
  systemPrompt: 'You are a task processor.',
});

await consumer.start();
```

## BullMQ (Redis)

```typescript
import { AgentQueueConsumer } from '@nuttingd/agent-queue-consumer';
import { BullMqQueueAdapter } from '@nuttingd/agent-queue-consumer/bullmq';

const adapter = new BullMqQueueAdapter({
  queueName: 'tasks',
  connection: {
    host: 'localhost',
    port: 6379,
    maxRetriesPerRequest: null, // required for BullMQ workers
  },
  deadLetterQueueName: 'tasks-dlq',
});

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  model: 'claude-sonnet-4-6',
  systemPrompt: 'You are a task processor.',
});

await consumer.start();
```

## Google Cloud Pub/Sub

```typescript
import { AgentQueueConsumer } from '@nuttingd/agent-queue-consumer';
import { PubSubQueueAdapter } from '@nuttingd/agent-queue-consumer/gcp-pubsub';

const adapter = new PubSubQueueAdapter({
  projectId: 'my-gcp-project',
  subscriptionName: 'tasks-sub',
  deadLetterTopicName: 'tasks-dlt',
});

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  model: 'claude-sonnet-4-6',
  systemPrompt: 'You are a task processor.',
});

await consumer.start();
```

## Azure Service Bus

```typescript
import { AgentQueueConsumer } from '@nuttingd/agent-queue-consumer';
import { ServiceBusQueueAdapter } from '@nuttingd/agent-queue-consumer/azure-service-bus';

const adapter = new ServiceBusQueueAdapter({
  connectionString: process.env.AZURE_SERVICE_BUS_CONNECTION_STRING!,
  queueName: 'tasks',
});

const consumer = new AgentQueueConsumer({
  queueAdapter: adapter,
  model: 'claude-sonnet-4-6',
  systemPrompt: 'You are a task processor.',
});

await consumer.start();
```

## Testing with Contract Suites

Each adapter can be validated against the existing contract test suite:

```typescript
import { describeQueueAdapter } from '@nuttingd/agent-queue-consumer/testing';
import { RabbitMqQueueAdapter } from '@nuttingd/agent-queue-consumer/rabbitmq';

describeQueueAdapter({
  createInstance: () => new RabbitMqQueueAdapter({
    url: 'amqp://localhost',
    queueName: 'test-queue',
    connection: mockConnection, // inject mock for unit tests
  }),
  teardown: (adapter) => adapter.stop(),
  enqueueMessage: async (body) => {
    // Use your mock/stub to enqueue
  },
});
```
