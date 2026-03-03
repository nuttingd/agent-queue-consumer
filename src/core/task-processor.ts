import type { AgentBackend } from '../types/agent-backend.js';
import type { TaskMessage, TaskResult, ToolDefinition } from '../types/index.js';
import { ClaudeAgentBackend } from '../backends/claude-agent-backend.js';
import { createMarkTaskCompletedTool } from '../tools/mark-task-completed.js';
import { createMarkTaskFailedTool } from '../tools/mark-task-failed.js';

export interface TaskProcessorOptions {
  systemPrompt?: string;
  model?: string;
  taskTimeout?: number;
  customTools?: ToolDefinition[];
  agentBackend?: AgentBackend;
  resultValidator?: (result: unknown) => void | Promise<void>;
}

export async function processTask(
  task: TaskMessage,
  options: TaskProcessorOptions = {},
): Promise<TaskResult> {
  const backend = options.agentBackend ?? new ClaudeAgentBackend();

  // Built-in tools (backend wraps these to detect completion)
  // If a resultValidator is provided, it runs inside onComplete — throwing
  // rejects the tool call so the LLM can retry with corrected output.
  const completedTool = createMarkTaskCompletedTool(task.taskId, (result) => {
    if (options.resultValidator) {
      options.resultValidator(result.result);
    }
  });
  const failedTool = createMarkTaskFailedTool(task.taskId, () => {});

  // All tools: built-in + custom
  const allTools = [completedTool, failedTool, ...(options.customTools ?? [])];

  return backend.processTask(task, allTools, {
    systemPrompt: options.systemPrompt,
    model: options.model,
    taskTimeout: options.taskTimeout,
    maxTurns: 50,
  });
}
