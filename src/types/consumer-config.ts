import { QueueAdapter } from './queue-adapter.js';
import { MessageHandler } from './message-handler.js';
import { ResultHandler } from './result-handler.js';
import { ToolDefinition } from './tool-definition.js';
import { AgentBackend } from './agent-backend.js';

export interface ConsumerConfig {
  queueAdapter: QueueAdapter;
  agentBackend?: AgentBackend;
  messageHandler?: MessageHandler;
  resultHandler?: ResultHandler;
  tools?: ToolDefinition[];
  systemPrompt?: string;
  model?: string;
  concurrency?: number;
  maxRetries?: number;
  taskTimeout?: number;
  heartbeatInterval?: number;
  shutdownTimeout?: number;
}
