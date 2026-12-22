import kodeSdk from '@shareai-lab/kode-sdk';

const { OpenAIProvider } = kodeSdk;

const parseToolArguments = (value) => {
  try {
    const params = typeof value === 'string' ? JSON.parse(value) : value;
    if (params && typeof params === 'object' && !Array.isArray(params)) return params;
  } catch {
    // A truncated argument list is not a request with default parameters.
  }
  throw new Error('Incomplete tool arguments');
};

/**
 * GPT-6 requires the Responses API when a request includes function tools.
 * The KODE SDK currently routes tool-enabled streams through Chat Completions,
 * so adapt its canonical messages and outputs at this provider boundary.
 */
export class Gpt6ResponsesProvider extends OpenAIProvider {
  constructor(apiKey, model, baseUrl) {
    super(apiKey, model, baseUrl, undefined, { api: 'responses' });
  }

  buildResponsesInput(messages = []) {
    const input = [];

    for (const message of messages) {
      const role = message?.role === 'system' ? 'developer' : message?.role;
      const blocks = Array.isArray(message?.content) ? message.content : [];
      const parts = [];

      for (const block of blocks) {
        if (block?.type === 'text' && block.text) {
          parts.push({
            type: role === 'assistant' ? 'output_text' : 'input_text',
            text: block.text,
          });
        } else if (block?.type === 'image_url' && block.image_url?.url) {
          parts.push({ type: 'input_image', image_url: block.image_url.url });
        } else if (block?.type === 'image') {
          if (block.url) {
            parts.push({ type: 'input_image', image_url: block.url });
          } else if (block.base64 && block.mime_type) {
            parts.push({
              type: 'input_image',
              image_url: `data:${block.mime_type};base64,${block.base64}`,
            });
          }
        } else if (block?.type === 'tool_use' && role === 'assistant') {
          input.push({
            type: 'function_call',
            call_id: block.id,
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          });
        } else if (block?.type === 'tool_result' && role !== 'assistant') {
          input.push({
            type: 'function_call_output',
            call_id: block.tool_use_id,
            output: typeof block.content === 'string'
              ? block.content
              : JSON.stringify(block.content ?? ''),
          });
        }
      }

      if (parts.length > 0) {
        input.push({ role, content: parts });
      }
    }

    return input;
  }

  async complete(messages, options = {}) {
    const body = {
      model: this.model,
      input: this.buildResponsesInput(messages),
    };

    if (options.system) body.instructions = options.system;
    if (Number.isFinite(options.maxTokens) && options.maxTokens > 0) {
      body.max_output_tokens = options.maxTokens;
    }
    if (Array.isArray(options.tools) && options.tools.length > 0) {
      body.tools = options.tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: tool.input_schema,
      }));
    }

    const response = await fetch(`${this.baseUrl}/responses`, {
      method: 'POST',
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`OpenAI Responses API error: ${response.status} ${errorBody}`);
    }

    const data = await response.json();
    if (data.status && data.status !== 'completed') throw new Error('Incomplete model response');
    const content = [];
    const callIds = new Set();
    for (const item of Array.isArray(data.output) ? data.output : []) {
      if (item?.type === 'message') {
        for (const part of Array.isArray(item.content) ? item.content : []) {
          if (part?.type === 'output_text' && typeof part.text === 'string') {
            content.push({ type: 'text', text: part.text });
          }
        }
      } else if (item?.type === 'function_call') {
        const id = item.call_id || item.id;
        if ((item.status && item.status !== 'completed') || typeof id !== 'string' || !id.trim() ||
          callIds.has(id) || typeof item.name !== 'string' || !item.name.trim()) {
          throw new Error('Incomplete tool call');
        }
        callIds.add(id);
        content.push({
          type: 'tool_use',
          id,
          name: item.name,
          input: parseToolArguments(item.arguments),
        });
      }
    }

    return {
      role: 'assistant',
      content,
      usage: data.usage
        ? {
            input_tokens: data.usage.input_tokens ?? 0,
            output_tokens: data.usage.output_tokens ?? 0,
          }
        : undefined,
      stop_reason: data.status,
    };
  }

  async *stream(messages, options = {}) {
    const result = await this.complete(messages, options);
    let index = 0;

    for (const block of result.content) {
      yield { type: 'content_block_start', index, content_block: block };
      if (block.type === 'text' && block.text) {
        yield {
          type: 'content_block_delta',
          index,
          delta: { type: 'text_delta', text: block.text },
        };
      } else if (block.type === 'tool_use') {
        yield {
          type: 'content_block_delta',
          index,
          delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
        };
      }
      yield { type: 'content_block_stop', index };
      index += 1;
    }

    if (result.usage) {
      yield { type: 'message_delta', usage: result.usage };
    }
    yield { type: 'message_stop' };
  }
}
