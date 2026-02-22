import { describeQueueAdapter } from '../../src/testing/contract/queue-adapter.contract-tests.js';
import { InMemoryQueueAdapter } from '../../src/testing/fakes/in-memory-queue-adapter.js';

let adapter: InMemoryQueueAdapter;

describeQueueAdapter({
  createInstance: () => {
    adapter = new InMemoryQueueAdapter();
    return adapter;
  },
  enqueueMessage: async (body: string) => {
    adapter.enqueue(body);
  },
});
