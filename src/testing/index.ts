// Contract test suites
export { describeQueueAdapter } from './contract/queue-adapter.contract-tests.js';
export { describeMessageHandler } from './contract/message-handler.contract-tests.js';
export { describeResultHandler } from './contract/result-handler.contract-tests.js';

// Contract test suite option types
export type { QueueAdapterContractOptions } from './contract/queue-adapter.contract-tests.js';
export type { MessageHandlerContractOptions } from './contract/message-handler.contract-tests.js';
export type { ResultHandlerContractOptions } from './contract/result-handler.contract-tests.js';

// Fakes
export { InMemoryQueueAdapter } from './fakes/in-memory-queue-adapter.js';
export { RecordingResultHandler } from './fakes/recording-result-handler.js';
export { StubMessageHandler } from './fakes/stub-message-handler.js';

// Helpers
export {
  createQueueMessage,
  createTaskMessage,
  createTaskResult,
} from './helpers/test-message-factory.js';
