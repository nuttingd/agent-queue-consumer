import { z } from 'zod';
import type { AgentBackend, BackendProcessOptions } from '../types/agent-backend.js';
import type { TaskMessage } from '../types/task-message.js';
import type { TaskResult } from '../types/task-result.js';
import type { ToolDefinition } from '../types/tool-definition.js';

export interface ClaudeBackendConfig {
  apiKey?: string;
  model: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string>;
  /** Extra parameters spread into every messages.create call
   *  (e.g. { temperature: 0.2 }) */
  extraCreateParams?: Record<string, unknown>;
}

export class ClaudeAgentBackend implements AgentBackend {
  private readonly config: ClaudeBackendConfig;

  constructor(config?: ClaudeBackendConfig) {
    this.config = config ?? { model: 'claude-sonnet-4-20250514' };
  }

  async processTask(
    task: TaskMessage,
    tools: ToolDefinition[],
    options: BackendProcessOptions,
  ): Promise<TaskResult> {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');

    const client = new Anthropic({
      apiKey: this.config.apiKey,
      ...(this.config.baseURL && { baseURL: this.config.baseURL }),
      ...(this.config.defaultHeaders && { defaultHeaders: this.config.defaultHeaders }),
    });

    const model = options.model ?? this.config.model;
    const maxTurns = options.maxTurns ?? 50;

    // Set up abort/timeout
    const abortController = new AbortController();
    if (options.abortSignal) {
      options.abortSignal.addEventListener('abort', () => abortController.abort());
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    if (options.taskTimeout) {
      timeoutHandle = setTimeout(() => abortController.abort(), options.taskTimeout);
    }

    // Build prompt
    let prompt = task.prompt;
    if (task.contextMetadata && Object.keys(task.contextMetadata).length > 0) {
      prompt += `\n\nContext:\n${JSON.stringify(task.contextMetadata, null, 2)}`;
    }

    // Convert tools to Anthropic format
    const anthropicTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: z.toJSONSchema(z.object(t.inputSchema)) as Record<string, unknown>,
    }));

    // Tool map for quick lookup
    const toolMap = new Map(tools.map((t) => [t.name, t]));

    // Build messages
    const messages: Array<{ role: 'user' | 'assistant'; content: any }> = [
      { role: 'user', content: prompt },
    ];

    const systemPrompt = task.systemPrompt ?? options.systemPrompt;

    let taskResult: TaskResult | undefined;

    try {
      for (let turn = 0; turn < maxTurns; turn++) {
        const response = await client.messages.create(
          {
            model,
            max_tokens: 4096,
            system: systemPrompt || undefined,
            messages,
            tools: anthropicTools as any,
            ...this.config.extraCreateParams,
          },
          { signal: abortController.signal },
        );

        // Add assistant response to history
        messages.push({ role: 'assistant', content: response.content });

        // Check if the response has tool use blocks
        const toolUseBlocks = response.content.filter(
          (block: any) => block.type === 'tool_use',
        );

        if (toolUseBlocks.length === 0) {
          // No tool calls — LLM ended without calling a completion tool
          break;
        }

        // Execute all tool calls and collect results
        const toolResults: any[] = [];

        for (const toolUse of toolUseBlocks) {
          const toolName = (toolUse as any).name as string;
          const toolId = (toolUse as any).id as string;
          const toolInput = (toolUse as any).input;
          const toolDef = toolMap.get(toolName);

          if (!toolDef) {
            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolId,
              content: `Error: Unknown tool "${toolName}". Available tools: ${tools.map((t) => t.name).join(', ')}`,
              is_error: true,
            });
            continue;
          }

          try {
            const result = await toolDef.handler(toolInput);

            // Detect completion tool calls
            if (toolName === 'mark_task_completed') {
              taskResult = {
                taskId: task.taskId,
                status: 'completed',
                result: toolInput.result,
              };
            } else if (toolName === 'mark_task_failed') {
              taskResult = {
                taskId: task.taskId,
                status: 'failed',
                reason: toolInput.reason,
              };
            }

            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolId,
              content: result.content.map((c) => c.text).join('\n'),
            });
          } catch (error) {
            toolResults.push({
              type: 'tool_result',
              tool_use_id: toolId,
              content: `Error: ${error instanceof Error ? error.message : String(error)}`,
              is_error: true,
            });
          }
        }

        // If a completion tool was called successfully, we're done
        if (taskResult) {
          return taskResult;
        }

        // Add tool results as user message
        messages.push({ role: 'user', content: toolResults });
      }
    } catch (error) {
      if (taskResult) {
        return taskResult;
      }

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

    // Max turns exhausted or LLM stopped without calling a completion tool
    return {
      taskId: task.taskId,
      status: 'failed',
      reason: 'LLM conversation ended without calling a completion tool',
    };
  }
}
