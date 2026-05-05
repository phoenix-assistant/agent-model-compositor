import type { CostEntry, TokenUsage } from './types.js';

// Pricing per 1M tokens (USD)
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'gpt-4o': { input: 2.5, output: 10 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'claude-sonnet-4-20250514': { input: 3, output: 15 },
  'claude-opus-4-20250514': { input: 15, output: 75 },
  'deepseek-chat': { input: 0.14, output: 0.28 },
  'deepseek-reasoner': { input: 0.55, output: 2.19 },
};

/**
 * CostTracker tracks cost, latency, and token usage per-model per-step.
 */
export class CostTracker {
  private entries: CostEntry[] = [];
  private customPricing: Record<string, { input: number; output: number }> = {};

  setPricing(model: string, inputPer1M: number, outputPer1M: number): void {
    this.customPricing[model] = { input: inputPer1M, output: outputPer1M };
  }

  record(step: string, model: string, usage: TokenUsage, latencyMs: number): CostEntry {
    const pricing = this.customPricing[model] || MODEL_PRICING[model] || { input: 0, output: 0 };
    const costUsd = (usage.promptTokens * pricing.input + usage.completionTokens * pricing.output) / 1_000_000;

    const entry: CostEntry = { step, model, usage, costUsd, latencyMs };
    this.entries.push(entry);
    return entry;
  }

  getEntries(): CostEntry[] {
    return [...this.entries];
  }

  getTotalCost(): number {
    return this.entries.reduce((s, e) => s + e.costUsd, 0);
  }

  getTotalTokens(): number {
    return this.entries.reduce((s, e) => s + e.usage.totalTokens, 0);
  }

  getSummary(): { totalCost: number; totalTokens: number; totalLatencyMs: number; byModel: Record<string, number> } {
    const byModel: Record<string, number> = {};
    let totalLatencyMs = 0;
    for (const e of this.entries) {
      byModel[e.model] = (byModel[e.model] || 0) + e.costUsd;
      totalLatencyMs += e.latencyMs;
    }
    return { totalCost: this.getTotalCost(), totalTokens: this.getTotalTokens(), totalLatencyMs, byModel };
  }

  reset(): void {
    this.entries = [];
  }
}
