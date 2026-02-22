import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import type { TaskMessage, TaskResult, ToolDefinition } from '../types/index.js';
import { createMarkTaskCompletedTool } from '../tools/mark-task-completed.js';
import { createMarkTaskFailedTool } from '../tools/mark-task-failed.js';

export interface TaskProcessorOptions {
  systemPrompt?: string;
  model?: string;
  taskTimeout?: number;
  customTools?: ToolDefinition[];
}

function toSdkTool(def: ToolDefinition) {
  return tool(def.name, def.description, def.inputSchema, async (args) => {
    try {
      const result = await def.handler(args);
      return { content: result.content, isError: result.isError };
    } catch (error) {
      return {
        content: [
          { type: 'text' as const, text: String(error instanceof Error ? error.message : error) },
        ],
        isError: true,
      };
    }
  });
}

export async function processTask(
  task: TaskMessage,
  options: TaskProcessorOptions = {},
): Promise<TaskResult> {
  let taskResult: TaskResult | undefined;
  const abortController = new AbortController();

  const onComplete = (result: TaskResult) => {
    taskResult = result;
  };

  // Built-in tools
  const completedTool = createMarkTaskCompletedTool(task.taskId, onComplete);
  const failedTool = createMarkTaskFailedTool(task.taskId, onComplete);

  // All tools: built-in + custom
  const allTools = [completedTool, failedTool, ...(options.customTools ?? [])];
  const sdkTools = allTools.map(toSdkTool);

  const mcpServer = createSdkMcpServer({
    name: '_builtin',
    tools: sdkTools,
  });

  // Build prompt — include contextMetadata if present, NEVER include stitchingMetadata
  let prompt = task.prompt;
  if (task.contextMetadata && Object.keys(task.contextMetadata).length > 0) {
    prompt += `\n\nContext:\n${JSON.stringify(task.contextMetadata, null, 2)}`;
  }

  // Set up timeout
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  if (options.taskTimeout) {
    timeoutHandle = setTimeout(() => {
      abortController.abort();
    }, options.taskTimeout);
  }

  try {
    const q = query({
      prompt,
      options: {
        abortController,
        mcpServers: { _builtin: mcpServer },
        systemPrompt: task.systemPrompt ?? options.systemPrompt,
        model: options.model,
        tools: [],
        permissionMode: 'bypassPermissions',
        allowDangerouslySkipPermissions: true,
        persistSession: false,
        maxTurns: 50,
      },
    });

    for await (const _ of q) {
      if (taskResult) {
        break;
      }
    }
  } catch (error) {
    // If we got a result before the error (e.g., abort after completion), use it
    if (taskResult) {
      return taskResult;
    }

    // Timeout case
    if (abortController.signal.aborted) {
      return {
        taskId: task.taskId,
        status: 'failed',
        reason: 'Task timed out',
      };
    }

    throw error;
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }

  if (!taskResult) {
    return {
      taskId: task.taskId,
      status: 'failed',
      reason: 'LLM conversation ended without calling a completion tool',
    };
  }

  return taskResult;
}
