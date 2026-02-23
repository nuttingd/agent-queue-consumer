import { vi } from 'vitest';
import { describeQueueAdapter } from '../../src/testing/contract/queue-adapter.contract-tests.js';

// ---------------------------------------------------------------------------
// In-memory Azure Service Bus simulation
// ---------------------------------------------------------------------------

interface MockServiceBusReceivedMessage {
  messageId: string;
  sequenceNumber: bigint;
  body: string;
  applicationProperties: Record<string, unknown>;
  deliveryCount: number;
}

let pendingMessages: MockServiceBusReceivedMessage[];
let inFlight: Map<string, MockServiceBusReceivedMessage>;
let nextMessageId: number;

function resetState() {
  pendingMessages = [];
  inFlight = new Map();
  nextMessageId = 1;
}

function buildMessage(body: string): MockServiceBusReceivedMessage {
  const id = nextMessageId++;
  return {
    messageId: `msg-${id}`,
    sequenceNumber: BigInt(id),
    body,
    applicationProperties: {},
    deliveryCount: 0,
  };
}

// ---------------------------------------------------------------------------
// Mock @azure/service-bus module
// ---------------------------------------------------------------------------

vi.mock('@azure/service-bus', () => {
  const MockServiceBusClient = vi.fn().mockImplementation(() => {
    const receiver = {
      receiveMessages: vi
        .fn()
        .mockImplementation(
          async (
            maxCount: number,
            _options?: { maxWaitTimeInMs?: number },
          ): Promise<MockServiceBusReceivedMessage[]> => {
            const batch = pendingMessages.splice(0, maxCount);
            for (const msg of batch) {
              inFlight.set(msg.messageId, msg);
            }
            return batch;
          },
        ),

      completeMessage: vi
        .fn()
        .mockImplementation(
          async (msg: MockServiceBusReceivedMessage): Promise<void> => {
            // Idempotent: don't throw if not found
            inFlight.delete(msg.messageId);
          },
        ),

      abandonMessage: vi
        .fn()
        .mockImplementation(
          async (msg: MockServiceBusReceivedMessage): Promise<void> => {
            const stored = inFlight.get(msg.messageId);
            if (stored) {
              inFlight.delete(msg.messageId);
              stored.deliveryCount += 1;
              pendingMessages.push(stored);
            }
          },
        ),

      renewMessageLock: vi
        .fn()
        .mockImplementation(
          async (_msg: MockServiceBusReceivedMessage): Promise<void> => {
            // no-op
          },
        ),

      deadLetterMessage: vi
        .fn()
        .mockImplementation(
          async (
            msg: MockServiceBusReceivedMessage,
            _options?: {
              deadLetterReason?: string;
              deadLetterErrorDescription?: string;
            },
          ): Promise<void> => {
            // Remove from in-flight; do not put back in pending
            inFlight.delete(msg.messageId);
          },
        ),

      close: vi.fn().mockResolvedValue(undefined),
    };

    return {
      createReceiver: vi.fn().mockReturnValue(receiver),
      close: vi.fn().mockResolvedValue(undefined),
    };
  });

  return { ServiceBusClient: MockServiceBusClient };
});

// Import the adapter AFTER the mock is set up
const { ServiceBusQueueAdapter } = await import(
  '../../src/adapters/azure-service-bus/service-bus-queue-adapter.js'
);

// ---------------------------------------------------------------------------
// Contract tests
// ---------------------------------------------------------------------------

describeQueueAdapter({
  createInstance: () => {
    resetState();
    return new ServiceBusQueueAdapter({
      connectionString: 'Endpoint=sb://fake.servicebus.windows.net/;SharedAccessKeyName=test;SharedAccessKey=dGVzdA==',
      queueName: 'test-queue',
      maxWaitTimeInMs: 0,
    });
  },
  enqueueMessage: async (body: string) => {
    pendingMessages.push(buildMessage(body));
  },
});
