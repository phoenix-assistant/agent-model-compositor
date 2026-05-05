# agent-model-compositor

TypeScript runtime for composing multiple LLMs within a single agent workflow.

## Features

- **Context Bridge** — automatic format translation between model APIs (OpenAI ↔ Anthropic ↔ DeepSeek)
- **Step Router** — declarative config defining which model handles which step (reasoning, coding, review)
- **Tool State Transfer** — preserve tool call results and pending state across model switches
- **Cost Attribution** — track cost, latency, tokens per-model per-step
- **Failover Engine** — automatic mid-session failover with context preservation

## Installation

```bash
npm install
npm run build
```

## Usage

### Programmatic

```typescript
import { CompositionRuntime } from '@agent-compositor/core';
import { OpenAIAdapter, AnthropicAdapter, DeepSeekAdapter } from '@agent-compositor/adapters';

const config = {
  name: 'code-review-pipeline',
  steps: [
    { name: 'reason', model: 'deepseek-reasoner', role: 'reasoning', temperature: 0.3 },
    { name: 'code', model: 'claude-sonnet-4-20250514', role: 'coding', temperature: 0.5 },
    { name: 'review', model: 'gpt-4o', role: 'review', temperature: 0.2 },
  ],
  failover: {
    maxRetries: 2,
    timeoutMs: 30000,
    fallbackModels: {
      'claude-sonnet-4-20250514': ['gpt-4o'],
      'gpt-4o': ['deepseek-chat'],
    },
  },
};

const runtime = new CompositionRuntime(config);
runtime.registerAdapter('deepseek-reasoner', new DeepSeekAdapter('deepseek-reasoner', { apiKey: '...' }));
runtime.registerAdapter('claude-sonnet-4-20250514', new AnthropicAdapter('claude-sonnet-4-20250514', { apiKey: '...' }));
runtime.registerAdapter('gpt-4o', new OpenAIAdapter('gpt-4o', { apiKey: '...' }));
runtime.enableFailover();

const result = await runtime.run('Implement a binary search function with tests');
console.log(result.output);
console.log(`Cost: $${result.totalCost.reduce((s, e) => s + e.costUsd, 0).toFixed(4)}`);
```

### CLI

```bash
compositor run --config pipeline.json --input "Build a REST API"
```

### Pipeline Config (JSON)

```json
{
  "name": "my-pipeline",
  "steps": [
    { "name": "plan", "model": "deepseek-reasoner", "role": "reasoning", "temperature": 0.3 },
    { "name": "implement", "model": "claude-sonnet-4-20250514", "role": "coding", "temperature": 0.5 },
    { "name": "review", "model": "gpt-4o", "role": "review", "temperature": 0.2 }
  ],
  "failover": {
    "maxRetries": 2,
    "timeoutMs": 30000,
    "fallbackModels": { "claude-sonnet-4-20250514": ["gpt-4o"] }
  }
}
```

## Architecture

```
packages/
  core/       — CompositionRuntime, ContextBridge, StepRouter, FailoverEngine, CostTracker
  adapters/   — OpenAI, Anthropic, DeepSeek adapters
  cli/        — CLI entry point
```

## License

MIT
