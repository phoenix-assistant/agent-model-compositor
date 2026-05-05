import { describe, it, expect } from 'vitest';
import { ContextBridge } from '../packages/core/src/context-bridge.js';
import { CostTracker } from '../packages/core/src/cost-tracker.js';
import { StepRouter } from '../packages/core/src/step-router.js';
import { FailoverEngine } from '../packages/core/src/failover-engine.js';
import { CompositionRuntime } from '../packages/core/src/composition-runtime.js';
import type { Message, ModelAdapter, ModelResponse, StepConfig, PipelineConfig } from '../packages/core/src/types.js';

// Mock adapter
function mockAdapter(name: string, response: Partial<ModelResponse> = {}): ModelAdapter {
  return {
    name,
    async chat(): Promise<ModelResponse> {
      return {
        content: response.content || `Response from ${name}`,
        tool_calls: response.tool_calls,
        usage: response.usage || { promptTokens: 100, completionTokens: 50, totalTokens: 150 },
        latencyMs: response.latencyMs || 200,
      };
    },
    async healthCheck() { return true; },
  };
}

function failingAdapter(name: string): ModelAdapter {
  return {
    name,
    async chat(): Promise<ModelResponse> { throw new Error(`${name} failed`); },
    async healthCheck() { return false; },
  };
}

describe('ContextBridge', () => {
  const bridge = new ContextBridge();

  it('converts messages to Anthropic format', () => {
    const messages: Message[] = [
      { role: 'system', content: 'You are helpful' },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there' },
    ];
    const result = bridge.toAnthropic(messages);
    expect(result.system).toBe('You are helpful');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toEqual({ role: 'user', content: 'Hello' });
    expect(result.messages[1]).toEqual({ role: 'assistant', content: 'Hi there' });
  });

  it('converts tool calls to Anthropic format', () => {
    const messages: Message[] = [
      { role: 'assistant', content: 'Let me check', tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'search', arguments: '{"q":"test"}' } }] },
    ];
    const result = bridge.toAnthropic(messages);
    const content = result.messages[0].content as any[];
    expect(content[0]).toEqual({ type: 'text', text: 'Let me check' });
    expect(content[1].type).toBe('tool_use');
    expect(content[1].name).toBe('search');
  });

  it('converts tool results to Anthropic format', () => {
    const messages: Message[] = [
      { role: 'tool', content: 'result data', tool_call_id: 'tc1' },
    ];
    const result = bridge.toAnthropic(messages);
    const content = result.messages[0].content as any[];
    expect(content[0].type).toBe('tool_result');
    expect(content[0].tool_use_id).toBe('tc1');
  });

  it('trims messages to budget', () => {
    const messages: Message[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'a'.repeat(4000) },
      { role: 'assistant', content: 'b'.repeat(4000) },
      { role: 'user', content: 'c'.repeat(400) },
    ];
    const trimmed = bridge.trimToBudget(messages, 1500);
    expect(trimmed.length).toBeLessThan(messages.length);
    // System message preserved
    expect(trimmed[0].role).toBe('system');
  });
});

describe('CostTracker', () => {
  it('records and calculates costs', () => {
    const tracker = new CostTracker();
    tracker.record('step1', 'gpt-4o', { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 }, 300);
    const entries = tracker.getEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].costUsd).toBeCloseTo(0.0075, 4); // (1000*2.5 + 500*10) / 1M
  });

  it('tracks multiple steps and summarizes', () => {
    const tracker = new CostTracker();
    tracker.record('step1', 'gpt-4o', { promptTokens: 1000, completionTokens: 500, totalTokens: 1500 }, 300);
    tracker.record('step2', 'deepseek-chat', { promptTokens: 2000, completionTokens: 1000, totalTokens: 3000 }, 150);
    const summary = tracker.getSummary();
    expect(summary.totalTokens).toBe(4500);
    expect(summary.totalLatencyMs).toBe(450);
    expect(Object.keys(summary.byModel)).toHaveLength(2);
  });

  it('supports custom pricing', () => {
    const tracker = new CostTracker();
    tracker.setPricing('custom-model', 1.0, 2.0);
    tracker.record('step1', 'custom-model', { promptTokens: 1000000, completionTokens: 500000, totalTokens: 1500000 }, 100);
    expect(tracker.getTotalCost()).toBeCloseTo(2.0, 4); // 1M*1 + 500K*2 / 1M
  });
});

describe('StepRouter', () => {
  it('executes a step with registered adapter', async () => {
    const router = new StepRouter();
    router.registerAdapter('gpt-4o', mockAdapter('gpt-4o'));
    const step: StepConfig = { name: 'test', model: 'gpt-4o', role: 'general' };
    const result = await router.executeStep(step, [{ role: 'user', content: 'hi' }]);
    expect(result.output).toBe('Response from gpt-4o');
    expect(result.step).toBe('test');
  });

  it('throws for unregistered adapter', async () => {
    const router = new StepRouter();
    const step: StepConfig = { name: 'test', model: 'unknown', role: 'general' };
    await expect(router.executeStep(step, [])).rejects.toThrow('No adapter registered');
  });
});

describe('FailoverEngine', () => {
  it('falls back to secondary model on failure', async () => {
    const adapters = new Map<string, ModelAdapter>();
    adapters.set('primary', failingAdapter('primary'));
    adapters.set('fallback', mockAdapter('fallback', { content: 'fallback response' }));

    const engine = new FailoverEngine(
      { maxRetries: 1, timeoutMs: 5000, fallbackModels: { primary: ['fallback'] } },
      adapters
    );

    const step: StepConfig = { name: 'test', model: 'primary', role: 'general' };
    const { response, modelUsed } = await engine.executeWithFailover('primary', [], step);
    expect(modelUsed).toBe('fallback');
    expect(response.content).toBe('fallback response');
  });

  it('throws when all models fail', async () => {
    const adapters = new Map<string, ModelAdapter>();
    adapters.set('primary', failingAdapter('primary'));
    adapters.set('fallback', failingAdapter('fallback'));

    const engine = new FailoverEngine(
      { maxRetries: 0, timeoutMs: 5000, fallbackModels: { primary: ['fallback'] } },
      adapters
    );

    const step: StepConfig = { name: 'test', model: 'primary', role: 'general' };
    await expect(engine.executeWithFailover('primary', [], step)).rejects.toThrow('All models failed');
  });

  it('checks health status', async () => {
    const adapters = new Map<string, ModelAdapter>();
    adapters.set('healthy', mockAdapter('healthy'));
    adapters.set('unhealthy', failingAdapter('unhealthy'));

    const engine = new FailoverEngine(
      { maxRetries: 0, timeoutMs: 5000, fallbackModels: {} },
      adapters
    );

    expect(await engine.checkHealth('healthy')).toBe(true);
    expect(await engine.checkHealth('unhealthy')).toBe(false);
  });
});

describe('CompositionRuntime', () => {
  it('runs a multi-step pipeline', async () => {
    const config: PipelineConfig = {
      name: 'test-pipeline',
      steps: [
        { name: 'reason', model: 'reasoner', role: 'reasoning' },
        { name: 'code', model: 'coder', role: 'coding' },
        { name: 'review', model: 'reviewer', role: 'review' },
      ],
    };

    const runtime = new CompositionRuntime(config);
    runtime.registerAdapter('reasoner', mockAdapter('reasoner', { content: 'Reasoning output' }));
    runtime.registerAdapter('coder', mockAdapter('coder', { content: 'Code output' }));
    runtime.registerAdapter('reviewer', mockAdapter('reviewer', { content: 'LGTM' }));

    const result = await runtime.run('Build a function');
    expect(result.steps).toHaveLength(3);
    expect(result.output).toBe('LGTM');
    expect(result.totalCost).toHaveLength(3);
  });

  it('handles tool calls in pipeline', async () => {
    const config: PipelineConfig = {
      name: 'tool-pipeline',
      steps: [{ name: 'agent', model: 'agent-model', role: 'general' }],
    };

    const runtime = new CompositionRuntime(config);
    runtime.registerAdapter('agent-model', mockAdapter('agent-model', {
      content: 'Using tool',
      tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'search', arguments: '{}' } }],
    }));

    const toolHandler = async () => [{ tool_call_id: 'tc1', content: 'search results' }];
    const result = await runtime.run('Search for X', toolHandler);
    expect(result.steps[0].tool_results).toHaveLength(1);
  });
});
