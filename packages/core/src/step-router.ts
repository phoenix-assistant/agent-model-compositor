import type { StepConfig, PipelineConfig, ModelAdapter, Message, StepResult, ToolResult } from './types.js';

/**
 * StepRouter determines which model handles each step and orchestrates execution order.
 */
export class StepRouter {
  private adapters: Map<string, ModelAdapter> = new Map();

  registerAdapter(name: string, adapter: ModelAdapter): void {
    this.adapters.set(name, adapter);
  }

  getAdapter(modelName: string): ModelAdapter | undefined {
    return this.adapters.get(modelName);
  }

  getSteps(config: PipelineConfig): StepConfig[] {
    return config.steps;
  }

  /**
   * Execute a single step with the appropriate model
   */
  async executeStep(
    step: StepConfig,
    messages: Message[],
    toolHandler?: (calls: import('./types.js').ToolCall[]) => Promise<ToolResult[]>
  ): Promise<StepResult> {
    const adapter = this.adapters.get(step.model);
    if (!adapter) throw new Error(`No adapter registered for model: ${step.model}`);

    const stepMessages = [...messages];
    if (step.systemPrompt) {
      stepMessages.unshift({ role: 'system', content: step.systemPrompt });
    }

    const start = Date.now();
    const response = await adapter.chat(stepMessages, step);
    const latencyMs = Date.now() - start;

    const result: StepResult = {
      step: step.name,
      model: step.model,
      output: response.content,
      tool_calls: response.tool_calls,
      usage: response.usage,
      latencyMs,
    };

    // Handle tool calls if handler provided
    if (response.tool_calls?.length && toolHandler) {
      result.tool_results = await toolHandler(response.tool_calls);
    }

    return result;
  }
}
