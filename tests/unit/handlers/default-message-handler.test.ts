import { describe, it, expect } from 'vitest';
import { DefaultMessageHandler } from '../../../src/handlers/default-message-handler.js';
import { createQueueMessage } from '../../../src/testing/helpers/test-message-factory.js';

describe('DefaultMessageHandler', () => {
  const handler = new DefaultMessageHandler();

  it('parses valid JSON with all fields', async () => {
    const message = createQueueMessage({
      body: JSON.stringify({
        taskId: 'task-1',
        prompt: 'Do something',
        contextMetadata: { key: 'value' },
        correlationMetadata: { correlationId: 'corr-1' },
        systemPrompt: 'You are a helper',
      }),
    });

    const result = await handler.parse(message);

    expect(result).toEqual({
      taskId: 'task-1',
      prompt: 'Do something',
      contextMetadata: { key: 'value' },
      correlationMetadata: { correlationId: 'corr-1' },
      systemPrompt: 'You are a helper',
    });
  });

  it('parses minimal JSON with defaults', async () => {
    const message = createQueueMessage({
      body: JSON.stringify({ taskId: 'task-2', prompt: 'Minimal' }),
    });

    const result = await handler.parse(message);

    expect(result.taskId).toBe('task-2');
    expect(result.prompt).toBe('Minimal');
    expect(result.correlationMetadata).toEqual({});
    expect(result.contextMetadata).toBeUndefined();
    expect(result.systemPrompt).toBeUndefined();
  });

  it('throws on invalid JSON', async () => {
    const message = createQueueMessage({ body: 'not json' });
    await expect(handler.parse(message)).rejects.toThrow('invalid JSON');
  });

  it('throws on missing taskId', async () => {
    const message = createQueueMessage({
      body: JSON.stringify({ prompt: 'hello' }),
    });
    await expect(handler.parse(message)).rejects.toThrow('missing or invalid taskId');
  });

  it('throws on missing prompt', async () => {
    const message = createQueueMessage({
      body: JSON.stringify({ taskId: 'task-1' }),
    });
    await expect(handler.parse(message)).rejects.toThrow('missing or invalid prompt');
  });

  it('throws on non-object body', async () => {
    const message = createQueueMessage({ body: '"just a string"' });
    await expect(handler.parse(message)).rejects.toThrow('body is not an object');
  });

  it('does not leak correlationMetadata into other fields', async () => {
    const message = createQueueMessage({
      body: JSON.stringify({
        taskId: 'task-1',
        prompt: 'Test',
        correlationMetadata: { secret: 'routing-key' },
      }),
    });

    const result = await handler.parse(message);

    // correlationMetadata should only be in its own field
    expect(result.correlationMetadata).toEqual({ secret: 'routing-key' });
    expect(result.prompt).not.toContain('routing-key');
    expect(result.contextMetadata).toBeUndefined();
  });
});
