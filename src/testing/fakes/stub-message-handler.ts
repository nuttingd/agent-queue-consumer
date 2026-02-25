import type { MessageHandler, QueueMessage, TaskMessage } from '../../types/index.js';

export class StubMessageHandler implements MessageHandler {
  private parseFn: (message: QueueMessage) => Promise<TaskMessage>;

  constructor(parseFn?: (message: QueueMessage) => Promise<TaskMessage>) {
    this.parseFn = parseFn ?? StubMessageHandler.defaultParse;
  }

  async parse(message: QueueMessage): Promise<TaskMessage> {
    return this.parseFn(message);
  }

  private static async defaultParse(message: QueueMessage): Promise<TaskMessage> {
    const parsed = JSON.parse(message.body) as {
      taskId: string;
      prompt: string;
      contextMetadata?: Record<string, unknown>;
      correlationMetadata?: Record<string, unknown>;
      systemPrompt?: string;
    };

    return {
      taskId: parsed.taskId,
      prompt: parsed.prompt,
      contextMetadata: parsed.contextMetadata,
      correlationMetadata: parsed.correlationMetadata ?? {},
      systemPrompt: parsed.systemPrompt,
    };
  }
}
