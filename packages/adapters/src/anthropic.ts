import type { ModelAdapter, ModelResponse, Message, StepConfig } from '@agent-compositor/core';
import { ContextBridge } from '@agent-compositor/core';

export interface AnthropicAdapterConfig {
  apiKey: string;
  defaultModel?: string;
}

export class AnthropicAdapter implements ModelAdapter {
  name: string;
  private config: AnthropicAdapterConfig;
  private bridge: ContextBridge;

  constructor(name: string, config: AnthropicAdapterConfig) {
    this.name = name;
    this.config = config;
    this.bridge = new ContextBridge();
  }

  async chat(messages: Message[], stepConfig: StepConfig): Promise<ModelResponse> {
    const start = Date.now();
    const { system, messages: anthropicMessages } = this.bridge.toAnthropic(messages);

    const body: Record<string, unknown> = {
      model: stepConfig.model || this.config.defaultModel || 'claude-sonnet-4-20250514',
      messages: anthropicMessages,
      max_tokens: stepConfig.maxTokens || 4096,
      temperature: stepConfig.temperature ?? 0.7,
    };
    if (system) body.system = system;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`Anthropic API error: ${res.status} ${await res.text()}`);
    const data = await res.json() as any;
    const parsed = this.bridge.fromAnthropic(data);

    return {
      content: parsed.content,
      tool_calls: parsed.tool_calls,
      usage: {
        promptTokens: data.usage.input_tokens,
        completionTokens: data.usage.output_tokens,
        totalTokens: data.usage.input_tokens + data.usage.output_tokens,
      },
      latencyMs: Date.now() - start,
    };
  }

  async healthCheck(): Promise<boolean> {
    // Anthropic doesn't have a lightweight health endpoint
    return true;
  }
}
