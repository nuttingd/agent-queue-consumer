import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import type { AgentBackend, BackendProcessOptions } from '../types/agent-backend.js';
import type { TaskMessage } from '../types/task-message.js';
import type { TaskResult } from '../types/task-result.js';
import type { ToolDefinition } from '../types/tool-definition.js';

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

export class ClaudeAgentBackend implements AgentBackend {
  async processTask(
    task: TaskMessage,
    tools: ToolDefinition[],
    options: BackendProcessOptions,
  ): Promise<TaskResult> {
    let taskResult: TaskResult | undefined;
    const abortController = new AbortController();

    // Wire external abort signal
    if (options.abortSignal) {
      options.abortSignal.addEventListener('abort', () => abortController.abort());
    }

    // Wrap tools to detect when completion tools are called
    const wrappedTools: ToolDefinition[] = tools.map((t) => ({
      ...t,
      handler: async (input: any) => {
        const result = await t.handler(input);
        if (t.name === 'mark_task_completed') {
          taskResult = { taskId: task.taskId, status: 'completed', result: input.result };
        } else if (t.name === 'mark_task_failed') {
          taskResult = { taskId: task.taskId, status: 'failed', reason: input.reason };
        }
        return result;
      },
    }));
    const sdkTools = wrappedTools.map(toSdkTool);

    const mcpServer = createSdkMcpServer({
      name: '_builtin',
      tools: sdkTools,
    });

    // Build prompt — include contextMetadata if present, NEVER include correlationMetadata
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
          maxTurns: options.maxTurns ?? 50,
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
}
