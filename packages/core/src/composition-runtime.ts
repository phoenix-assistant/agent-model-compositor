import type { PipelineConfig, Message, CompositionResult, ToolCall, ToolResult, ModelAdapter } from './types.js';
import { ContextBridge } from './context-bridge.js';
import { StepRouter } from './step-router.js';
import { FailoverEngine } from './failover-engine.js';
import { CostTracker } from './cost-tracker.js';

/**
 * CompositionRuntime orchestrates multi-model pipelines.
 */
export class CompositionRuntime {
  private bridge: ContextBridge;
  private router: StepRouter;
  private failover: FailoverEngine | null = null;
  private costTracker: CostTracker;
  private config: PipelineConfig;

  constructor(config: PipelineConfig) {
    this.config = config;
    this.bridge = new ContextBridge();
    this.router = new StepRouter();
    this.costTracker = new CostTracker();
  }

  registerAdapter(name: string, adapter: ModelAdapter): void {
    this.router.registerAdapter(name, adapter);
  }

  enableFailover(): void {
    if (this.config.failover) {
      const adapters = new Map<string, ModelAdapter>();
      for (const step of this.config.steps) {
        const a = this.router.getAdapter(step.model);
        if (a) adapters.set(step.model, a);
        // Also register fallbacks
        const fallbacks = this.config.failover.fallbackModels[step.model] || [];
        for (const fb of fallbacks) {
          const fa = this.router.getAdapter(fb);
          if (fa) adapters.set(fb, fa);
        }
      }
      this.failover = new FailoverEngine(this.config.failover, adapters);
    }
  }

  /**
   * Run the full pipeline
   */
  async run(
    input: string,
    toolHandler?: (calls: ToolCall[]) => Promise<ToolResult[]>
  ): Promise<CompositionResult> {
    const messages: Message[] = [{ role: 'user', content: input }];
    const stepResults: CompositionResult['steps'] = [];
    const startTime = Date.now();

    for (const step of this.config.steps) {
      let result;

      if (this.failover) {
        const { response, modelUsed } = await this.failover.executeWithFailover(
          step.model, messages, step
        );
        const latencyMs = response.latencyMs;
        result = {
          step: step.name,
          model: modelUsed,
          output: response.content,
          tool_calls: response.tool_calls,
          tool_results: undefined as ToolResult[] | undefined,
          usage: response.usage,
          latencyMs,
        };

        if (response.tool_calls?.length && toolHandler) {
          result.tool_results = await toolHandler(response.tool_calls);
        }
      } else {
        result = await this.router.executeStep(step, messages, toolHandler);
      }

      this.costTracker.record(result.step, result.model, result.usage, result.latencyMs);

      // Append assistant response to conversation
      messages.push({ role: 'assistant', content: result.output, tool_calls: result.tool_calls });

      // Append tool results if any
      if (result.tool_results) {
        for (const tr of result.tool_results) {
          messages.push({ role: 'tool', content: tr.content, tool_call_id: tr.tool_call_id });
        }
      }

      stepResults.push(result);
    }

    return {
      output: stepResults[stepResults.length - 1]?.output || '',
      steps: stepResults,
      totalCost: this.costTracker.getEntries(),
      totalLatencyMs: Date.now() - startTime,
    };
  }

  getCostTracker(): CostTracker {
    return this.costTracker;
  }

  getContextBridge(): ContextBridge {
    return this.bridge;
  }
}
