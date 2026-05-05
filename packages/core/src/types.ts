// Core types for agent-model-compositor

export interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolResult {
  tool_call_id: string;
  content: string;
}

export interface StepConfig {
  name: string;
  model: string;
  role: 'reasoning' | 'coding' | 'review' | 'general';
  temperature?: number;
  tools?: ToolDefinition[];
  maxTokens?: number;
  systemPrompt?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface PipelineConfig {
  name: string;
  steps: StepConfig[];
  failover?: FailoverConfig;
}

export interface FailoverConfig {
  maxRetries: number;
  timeoutMs: number;
  fallbackModels: Record<string, string[]>;
}

export interface ModelAdapter {
  name: string;
  chat(messages: Message[], config: StepConfig): Promise<ModelResponse>;
  healthCheck(): Promise<boolean>;
}

export interface ModelResponse {
  content: string;
  tool_calls?: ToolCall[];
  usage: TokenUsage;
  latencyMs: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CostEntry {
  step: string;
  model: string;
  usage: TokenUsage;
  costUsd: number;
  latencyMs: number;
}

export interface CompositionResult {
  output: string;
  steps: StepResult[];
  totalCost: CostEntry[];
  totalLatencyMs: number;
}

export interface StepResult {
  step: string;
  model: string;
  output: string;
  tool_calls?: ToolCall[];
  tool_results?: ToolResult[];
  usage: TokenUsage;
  latencyMs: number;
}
