import { OpenAIAdapter, type OpenAIAdapterConfig } from './openai.js';

export interface DeepSeekAdapterConfig {
  apiKey: string;
  defaultModel?: string;
}

/**
 * DeepSeek uses OpenAI-compatible API
 */
export class DeepSeekAdapter extends OpenAIAdapter {
  constructor(name: string, config: DeepSeekAdapterConfig) {
    const openaiConfig: OpenAIAdapterConfig = {
      apiKey: config.apiKey,
      baseUrl: 'https://api.deepseek.com/v1',
      defaultModel: config.defaultModel || 'deepseek-chat',
    };
    super(name, openaiConfig);
  }
}
