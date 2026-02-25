import type { MessageHandler, QueueMessage, TaskMessage } from '../types/index.js';

export class DefaultMessageHandler implements MessageHandler {
  async parse(message: QueueMessage): Promise<TaskMessage> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(message.body);
    } catch {
      throw new Error(`Failed to parse message ${message.id}: invalid JSON`);
    }

    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error(`Failed to parse message ${message.id}: body is not an object`);
    }

    const body = parsed as Record<string, unknown>;

    if (typeof body.taskId !== 'string' || !body.taskId) {
      throw new Error(`Failed to parse message ${message.id}: missing or invalid taskId`);
    }

    if (typeof body.prompt !== 'string' || !body.prompt) {
      throw new Error(`Failed to parse message ${message.id}: missing or invalid prompt`);
    }

    return {
      taskId: body.taskId,
      prompt: body.prompt,
      contextMetadata: body.contextMetadata as Record<string, unknown> | undefined,
      correlationMetadata: (body.correlationMetadata as Record<string, unknown>) ?? {},
      systemPrompt: body.systemPrompt as string | undefined,
    };
  }
}
