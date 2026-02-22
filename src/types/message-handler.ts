import { QueueMessage } from './queue-message.js';
import { TaskMessage } from './task-message.js';

export interface MessageHandler {
  parse(message: QueueMessage): Promise<TaskMessage>;
}
