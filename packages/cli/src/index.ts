#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CompositionRuntime } from '@agent-compositor/core';
import type { PipelineConfig } from '@agent-compositor/core';
import { OpenAIAdapter } from '@agent-compositor/adapters';
import { AnthropicAdapter } from '@agent-compositor/adapters';
import { DeepSeekAdapter } from '@agent-compositor/adapters';

function loadConfig(path: string): PipelineConfig {
  const raw = readFileSync(resolve(path), 'utf-8');
  // Simple YAML-like parser for basic configs (or JSON)
  if (path.endsWith('.json')) return JSON.parse(raw);
  // For YAML, we'd need a parser — for now support JSON
  throw new Error('Only JSON config supported currently. YAML support coming soon.');
}

function createAdapter(model: string) {
  if (model.startsWith('gpt-') || model.startsWith('o1') || model.startsWith('o3')) {
    return new OpenAIAdapter(model, { apiKey: process.env.OPENAI_API_KEY || '' });
  }
  if (model.startsWith('claude-')) {
    return new AnthropicAdapter(model, { apiKey: process.env.ANTHROPIC_API_KEY || '' });
  }
  if (model.startsWith('deepseek')) {
    return new DeepSeekAdapter(model, { apiKey: process.env.DEEPSEEK_API_KEY || '' });
  }
  // Default to OpenAI-compatible
  return new OpenAIAdapter(model, { apiKey: process.env.OPENAI_API_KEY || '' });
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] !== 'run' || !args.includes('--config')) {
    console.log('Usage: compositor run --config <pipeline.json> --input <prompt>');
    process.exit(1);
  }

  const configIdx = args.indexOf('--config');
  const configPath = args[configIdx + 1];
  const inputIdx = args.indexOf('--input');
  const input = inputIdx !== -1 ? args[inputIdx + 1] : 'Hello';

  const config = loadConfig(configPath);
  const runtime = new CompositionRuntime(config);

  // Register adapters for all models in pipeline
  const models = new Set(config.steps.map(s => s.model));
  for (const model of models) {
    runtime.registerAdapter(model, createAdapter(model));
  }

  if (config.failover) runtime.enableFailover();

  const result = await runtime.run(input);

  console.log('\n=== Composition Result ===');
  console.log(`Output: ${result.output}`);
  console.log(`\nSteps: ${result.steps.length}`);
  for (const step of result.steps) {
    console.log(`  [${step.step}] model=${step.model} tokens=${step.usage.totalTokens} latency=${step.latencyMs}ms`);
  }
  console.log(`\nTotal cost: $${result.totalCost.reduce((s, e) => s + e.costUsd, 0).toFixed(6)}`);
  console.log(`Total latency: ${result.totalLatencyMs}ms`);
}

main().catch(e => { console.error(e); process.exit(1); });
