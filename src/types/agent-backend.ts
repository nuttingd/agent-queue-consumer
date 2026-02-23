import type { TaskMessage } from './task-message.js';
import type { TaskResult } from './task-result.js';
import type { ToolDefinition } from './tool-definition.js';

export interface BackendProcessOptions {
  systemPrompt?: string;
  model?: string;
  taskTimeout?: number;
  maxTurns?: number;
  abortSignal?: AbortSignal;
}

export interface AgentBackend {
  processTask(
    task: TaskMessage,
    tools: ToolDefinition[],
    options: BackendProcessOptions,
  ): Promise<TaskResult>;
}
