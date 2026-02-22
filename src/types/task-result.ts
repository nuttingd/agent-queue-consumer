export interface TaskResult {
  taskId: string;
  status: 'completed' | 'failed';
  result?: unknown;
  reason?: string;
}
