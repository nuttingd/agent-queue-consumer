import { vi } from 'vitest';
import { describeQueueAdapter } from '../../src/testing/contract/queue-adapter.contract-tests.js';

// ---------------------------------------------------------------------------
// In-memory GCP Pub/Sub simulation
// ---------------------------------------------------------------------------

interface StoredMessage {
  ackId: string;
  message: {
    messageId: string;
    data: Buffer;
    attributes: Record<string, string>;
  };
  deliveryAttempt: number;
}

let pendingMessages: StoredMessage[];
let inFlight: Map<string, StoredMessage>;
let ackedIds: Set<string>;
let nextId: number;

function resetState() {
  pendingMessages = [];
  inFlight = new Map();
  ackedIds = new Set();
  nextId = 1;
}

function buildMessage(body: string): StoredMessage {
  const id = nextId++;
  return {
    ackId: `ack-${id}`,
    message: {
      messageId: `msg-${id}`,
      data: Buffer.from(body, 'utf-8'),
      attributes: {},
    },
    deliveryAttempt: 1,
  };
}

// ---------------------------------------------------------------------------
// Mock @google-cloud/pubsub module
// ---------------------------------------------------------------------------

vi.mock('@google-cloud/pubsub', () => {
  const mockSubscriberClient = vi.fn().mockImplementation(() => ({
    pull: vi.fn().mockImplementation(
      async (request: { subscription: string; maxMessages: number }) => {
        const count = Math.min(request.maxMessages, pendingMessages.length);
        const pulled = pendingMessages.splice(0, count);

        for (const msg of pulled) {
          inFlight.set(msg.ackId, msg);
        }

        return [{ receivedMessages: pulled }];
      },
    ),

    acknowledge: vi.fn().mockImplementation(
      async (request: { subscription: string; ackIds: string[] }) => {
        for (const ackId of request.ackIds) {
          inFlight.delete(ackId);
          ackedIds.add(ackId);
        }
      },
    ),

    modifyAckDeadline: vi.fn().mockImplementation(
      async (request: {
        subscription: string;
        ackIds: string[];
        ackDeadlineSeconds: number;
      }) => {
        if (request.ackDeadlineSeconds === 0) {
          // Reject: move messages from in-flight back to pending
          for (const ackId of request.ackIds) {
            const msg = inFlight.get(ackId);
            if (msg) {
              inFlight.delete(ackId);
              msg.deliveryAttempt += 1;
              pendingMessages.push(msg);
            }
          }
        }
        // Non-zero deadline (extendVisibility): no-op for in-memory simulation
      },
    ),

    close: vi.fn().mockResolvedValue(undefined),
  }));

  const MockPubSub = vi.fn().mockImplementation(() => ({
    topic: vi.fn().mockReturnValue({
      publishMessage: vi.fn().mockResolvedValue('dlq-msg-id'),
    }),
    close: vi.fn().mockResolvedValue(undefined),
  }));

  return {
    PubSub: MockPubSub,
    v1: {
      SubscriberClient: mockSubscriberClient,
    },
  };
});

// Import the adapter AFTER the mock is set up
const { PubSubQueueAdapter } = await import(
  '../../src/adapters/gcp-pubsub/pubsub-queue-adapter.js'
);

// ---------------------------------------------------------------------------
// Contract tests
// ---------------------------------------------------------------------------

describeQueueAdapter({
  createInstance: () => {
    resetState();
    return new PubSubQueueAdapter({
      projectId: 'test-project',
      subscriptionName: 'test-subscription',
      deadLetterTopicName: 'test-dlq-topic',
    });
  },
  enqueueMessage: async (body: string) => {
    pendingMessages.push(buildMessage(body));
  },
});
