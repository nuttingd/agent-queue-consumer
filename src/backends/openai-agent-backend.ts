import { z } from 'zod';
import type { AgentBackend, BackendProcessOptions } from '../types/agent-backend.js';
import type { TaskMessage } from '../types/task-message.js';
import type { TaskResult } from '../types/task-result.js';
import type { ToolDefinition } from '../types/tool-definition.js';

export interface OpenAiBackendConfig {
  apiKey?: string;
  model: string;
  baseURL?: string;
  defaultHeaders?: Record<string, string>;
  /** Extra parameters spread into every chat.completions.create call
   *  (e.g. { reasoning_effort: 'low', temperature: 0.2 }) */
  extraCreateParams?: Record<string, unknown>;
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

export class OpenAiAgentBackend implements AgentBackend {
  private readonly config: OpenAiBackendConfig;

  constructor(config: OpenAiBackendConfig) {
    this.config = config;
  }

  async processTask(
    task: TaskMessage,
    tools: ToolDefinition[],
    options: BackendProcessOptions,
  ): Promise<TaskResult> {
    // Dynamic import to keep openai as an optional dependency
    const { default: OpenAI } = await import('openai');

    const client = new OpenAI({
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

    // Build messages
    const messages: ChatMessage[] = [];
    const systemPrompt = task.systemPrompt ?? options.systemPrompt;
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({ role: 'user', content: prompt });

    // Convert tools to OpenAI format
    const openAiTools = tools.map((t) => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: z.toJSONSchema(z.object(t.inputSchema)),
      },
    }));

    // Tool map for quick lookup
    const toolMap = new Map(tools.map((t) => [t.name, t]));

    let taskResult: TaskResult | undefined;

    try {
      for (let turn = 0; turn < maxTurns; turn++) {
        const response = await client.chat.completions.create(
          {
            model,
            messages: messages as any,
            tools: openAiTools as any,
            ...this.config.extraCreateParams,
          },
          { signal: abortController.signal },
        );

        const choice = response.choices[0];
        if (!choice) {
          break;
        }

        const assistantMessage = choice.message;

        // Add assistant message to history
        messages.push({
          role: 'assistant',
          content: assistantMessage.content,
          ...(assistantMessage.tool_calls && { tool_calls: assistantMessage.tool_calls as any }),
        });

        // If no tool calls, the LLM ended without calling a completion tool
        if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
          break;
        }

        // Execute all tool calls (handles parallel tool calls)
        for (const toolCall of assistantMessage.tool_calls) {
          // Cast to function tool call (we only register function tools)
          const fn = (toolCall as any).function as { name: string; arguments: string };
          const toolName = fn.name;
          const toolDef = toolMap.get(toolName);

          let toolResultContent: string;

          if (!toolDef) {
            // Unknown tool — send error back to LLM so it can self-correct
            toolResultContent = `Error: Unknown tool "${toolName}". Available tools: ${tools.map((t) => t.name).join(', ')}`;
          } else {
            try {
              const parsedArgs = JSON.parse(fn.arguments);
              const result = await toolDef.handler(parsedArgs);

              // Detect completion tool calls
              if (toolName === 'mark_task_completed') {
                taskResult = {
                  taskId: task.taskId,
                  status: 'completed',
                  result: parsedArgs.result,
                };
              } else if (toolName === 'mark_task_failed') {
                taskResult = {
                  taskId: task.taskId,
                  status: 'failed',
                  reason: parsedArgs.reason,
                };
              }

              toolResultContent = result.content.map((c) => c.text).join('\n');
            } catch (error) {
              // Tool handler errors are sent back to the LLM, not thrown
              toolResultContent = `Error: ${error instanceof Error ? error.message : String(error)}`;
            }
          }

          messages.push({
            role: 'tool',
            content: toolResultContent,
            tool_call_id: toolCall.id,
          });
        }

        // If a completion tool was called, we're done
        if (taskResult) {
          return taskResult;
        }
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

      // LLM API errors are thrown (consumer retry/dead-letter handles them)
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
