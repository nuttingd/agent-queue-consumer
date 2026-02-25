import { describeMessageHandler } from '../../src/testing/index.js';
import { DefaultMessageHandler } from '../../src/handlers/default-message-handler.js';
import { createQueueMessage } from '../../src/testing/helpers/test-message-factory.js';

describeMessageHandler({
  createInstance: () => new DefaultMessageHandler(),
  createValidMessage: () =>
    createQueueMessage({
      body: JSON.stringify({
        taskId: 'task-contract',
        prompt: 'Contract test prompt',
        correlationMetadata: { key: 'value' },
      }),
    }),
  createInvalidMessage: () =>
    createQueueMessage({
      body: 'not valid JSON',
    }),
});
