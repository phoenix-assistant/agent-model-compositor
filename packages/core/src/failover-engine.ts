import type { ModelAdapter, StepConfig, Message, ModelResponse } from './types.js';

export interface FailoverOptions {
  maxRetries: number;
  timeoutMs: number;
  fallbackModels: Record<string, string[]>;
}

/**
 * FailoverEngine provides automatic mid-session failover with context preservation.
 */
export class FailoverEngine {
  private options: FailoverOptions;
  private adapters: Map<string, ModelAdapter>;
  private healthStatus: Map<string, boolean> = new Map();

  constructor(options: FailoverOptions, adapters: Map<string, ModelAdapter>) {
    this.options = options;
    this.adapters = adapters;
  }

  /**
   * Execute with failover — tries primary model, falls back on failure
   */
  async executeWithFailover(
    primaryModel: string,
    messages: Message[],
    config: StepConfig
  ): Promise<{ response: ModelResponse; modelUsed: string }> {
    const models = [primaryModel, ...(this.options.fallbackModels[primaryModel] || [])];

    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      const adapter = this.adapters.get(model);
      if (!adapter) continue;

      for (let retry = 0; retry <= (i === 0 ? this.options.maxRetries : 0); retry++) {
        try {
          const response = await this.withTimeout(
            adapter.chat(messages, { ...config, model }),
            this.options.timeoutMs
          );
          this.healthStatus.set(model, true);
          return { response, modelUsed: model };
        } catch (err) {
          this.healthStatus.set(model, false);
          if (retry === this.options.maxRetries || i > 0) break;
        }
      }
    }

    throw new Error(`All models failed for step: ${config.name}`);
  }

  async checkHealth(modelName: string): Promise<boolean> {
    const adapter = this.adapters.get(modelName);
    if (!adapter) return false;
    try {
      const healthy = await adapter.healthCheck();
      this.healthStatus.set(modelName, healthy);
      return healthy;
    } catch {
      this.healthStatus.set(modelName, false);
      return false;
    }
  }

  getHealthStatus(): Map<string, boolean> {
    return new Map(this.healthStatus);
  }

  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms);
      promise.then(v => { clearTimeout(timer); resolve(v); }).catch(e => { clearTimeout(timer); reject(e); });
    });
  }
}
