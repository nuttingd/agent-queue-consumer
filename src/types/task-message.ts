export interface TaskMessage {
  taskId: string;
  /** LLM-visible: The primary task instruction sent to the LLM */
  prompt: string;
  /** LLM-visible: Optional additional context available to the LLM */
  contextMetadata?: Record<string, unknown>;
  /** LLM-INVISIBLE: Routing/correlation data NEVER exposed to the LLM. Used exclusively by deterministic code for result delivery and tracing. */
  correlationMetadata: Record<string, unknown>;
  /** LLM-visible: Per-message system prompt override */
  systemPrompt?: string;
}
