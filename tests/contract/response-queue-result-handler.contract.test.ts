import { describeResultHandler } from '../../src/testing/index.js';
import { ResponseQueueResultHandler } from '../../src/handlers/response-queue-result-handler.js';

describeResultHandler({
  name: 'ResponseQueueResultHandler',
  createInstance: () => new ResponseQueueResultHandler(async () => {}),
});
