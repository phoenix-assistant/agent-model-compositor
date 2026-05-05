import type { Message } from './types.js';

/**
 * ContextBridge translates messages between different model API formats.
 * Currently supports: OpenAI, Anthropic, DeepSeek (OpenAI-compatible)
 */
export class ContextBridge {
  /**
   * Convert messages to Anthropic format
   */
  toAnthropic(messages: Message[]): { system?: string; messages: AnthropicMessage[] } {
    let system: string | undefined;
    const out: AnthropicMessage[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        system = msg.content;
      } else if (msg.role === 'user') {
        out.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        if (msg.tool_calls?.length) {
          const content: AnthropicContent[] = [];
          if (msg.content) content.push({ type: 'text', text: msg.content });
          for (const tc of msg.tool_calls) {
            content.push({
              type: 'tool_use',
              id: tc.id,
              name: tc.function.name,
              input: JSON.parse(tc.function.arguments),
            });
          }
          out.push({ role: 'assistant', content });
        } else {
          out.push({ role: 'assistant', content: msg.content });
        }
      } else if (msg.role === 'tool') {
        out.push({
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: msg.tool_call_id!, content: msg.content }],
        });
      }
    }
    return { system, messages: out };
  }

  /**
   * Convert messages to OpenAI format (passthrough — our internal format IS OpenAI)
   */
  toOpenAI(messages: Message[]): Message[] {
    return messages;
  }

  /**
   * Convert Anthropic response back to internal format
   */
  fromAnthropic(response: AnthropicResponse): { content: string; tool_calls?: import('./types.js').ToolCall[] } {
    let text = '';
    const toolCalls: import('./types.js').ToolCall[] = [];

    for (const block of response.content) {
      if (block.type === 'text') text += block.text;
      else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          type: 'function',
          function: { name: block.name, arguments: JSON.stringify(block.input) },
        });
      }
    }
    return { content: text, tool_calls: toolCalls.length ? toolCalls : undefined };
  }

  /**
   * Trim messages to fit within a token budget (approximate)
   */
  trimToBudget(messages: Message[], maxTokens: number): Message[] {
    // Rough estimate: 4 chars per token
    const estimate = (m: Message) => Math.ceil(m.content.length / 4);
    let total = messages.reduce((s, m) => s + estimate(m), 0);
    const result = [...messages];

    // Remove oldest non-system messages until under budget
    while (total > maxTokens && result.length > 1) {
      const idx = result.findIndex(m => m.role !== 'system');
      if (idx === -1) break;
      total -= estimate(result[idx]);
      result.splice(idx, 1);
    }
    return result;
  }
}

// Anthropic types (minimal)
interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContent[];
}

interface AnthropicContent {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: string;
}

interface AnthropicResponse {
  content: Array<{ type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown }>;
}
