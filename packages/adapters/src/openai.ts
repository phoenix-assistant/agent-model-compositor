import type { ModelAdapter, ModelResponse, Message, StepConfig } from '@agent-compositor/core';

export interface OpenAIAdapterConfig {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
}

export class OpenAIAdapter implements ModelAdapter {
  name: string;
  private config: OpenAIAdapterConfig;

  constructor(name: string, config: OpenAIAdapterConfig) {
    this.name = name;
    this.config = config;
  }

  async chat(messages: Message[], stepConfig: StepConfig): Promise<ModelResponse> {
    const baseUrl = this.config.baseUrl || 'https://api.openai.com/v1';
    const start = Date.now();

    const body: Record<string, unknown> = {
      model: stepConfig.model || this.config.defaultModel,
      messages,
      temperature: stepConfig.temperature ?? 0.7,
    };
    if (stepConfig.maxTokens) body.max_tokens = stepConfig.maxTokens;
    if (stepConfig.tools?.length) body.tools = stepConfig.tools;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.config.apiKey}` },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`OpenAI API error: ${res.status} ${await res.text()}`);
    const data = await res.json() as any;
    const choice = data.choices[0];

    return {
      content: choice.message.content || '',
      tool_calls: choice.message.tool_calls,
      usage: {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      },
      latencyMs: Date.now() - start,
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const baseUrl = this.config.baseUrl || 'https://api.openai.com/v1';
      const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
      });
      return res.ok;
    } catch { return false; }
  }
}
