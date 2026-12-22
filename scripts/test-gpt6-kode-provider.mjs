import assert from 'node:assert/strict';
import { Gpt6ResponsesProvider } from '../server/agent/gpt6ResponsesProvider.mjs';

const originalFetch = globalThis.fetch;
const requests = [];

try {
  globalThis.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({
      status: 'completed',
      output: [
        {
          id: 'fc_response_id',
          type: 'function_call',
          call_id: 'call_tool_1',
          name: 'lookup',
          arguments: '{"query":"test"}',
        },
        {
          id: 'msg_response_id',
          type: 'message',
          content: [{ type: 'output_text', text: 'Done.' }],
        },
      ],
      usage: { input_tokens: 11, output_tokens: 7 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const provider = new Gpt6ResponsesProvider('test-key', 'gpt-6.1-sol', 'https://api.example/v1');
  const tools = [{
    name: 'lookup',
    description: 'Look up a record.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } } },
  }];
  const result = await provider.complete([
    { role: 'user', content: [{ type: 'text', text: 'Find this record.' }] },
  ], { system: 'Use tools when needed.', tools, maxTokens: 256 });

  assert.equal(requests[0].url, 'https://api.example/v1/responses');
  assert.equal(requests[0].body.model, 'gpt-6.1-sol');
  assert.equal(requests[0].body.max_output_tokens, 256);
  assert.ok(!Object.hasOwn(requests[0].body, 'temperature'));
  assert.deepEqual(requests[0].body.tools[0], {
    type: 'function',
    name: 'lookup',
    description: 'Look up a record.',
    parameters: tools[0].input_schema,
  });
  assert.deepEqual(result.content, [
    { type: 'tool_use', id: 'call_tool_1', name: 'lookup', input: { query: 'test' } },
    { type: 'text', text: 'Done.' },
  ]);
  assert.deepEqual(result.usage, { input_tokens: 11, output_tokens: 7 });

  await provider.complete([
    { role: 'assistant', content: [{ type: 'tool_use', id: 'call_tool_1', name: 'lookup', input: { query: 'test' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_tool_1', content: { result: 'found' } }] },
  ]);
  assert.deepEqual(requests[1].body.input, [
    { type: 'function_call', call_id: 'call_tool_1', name: 'lookup', arguments: '{"query":"test"}' },
    { type: 'function_call_output', call_id: 'call_tool_1', output: '{"result":"found"}' },
  ]);

  const streamed = [];
  for await (const chunk of provider.stream([
    { role: 'user', content: [{ type: 'text', text: 'Return a result.' }] },
  ])) streamed.push(chunk.type);
  assert.deepEqual(streamed, [
    'content_block_start', 'content_block_delta', 'content_block_stop',
    'content_block_start', 'content_block_delta', 'content_block_stop',
    'message_delta', 'message_stop',
  ]);

  const valid = { type: 'function_call', call_id: 'call-1', name: 'lookup', arguments: '{}' };
  for (const invalid of [
    { ...valid, status: 'incomplete' }, { ...valid, call_id: '' }, valid,
    ...[undefined, null, 'null', '[]', '42', '{'].map(value => ({ ...valid, call_id: 'other', arguments: value })),
  ]) {
    globalThis.fetch = async () => Response.json({ status: 'completed', output: [valid, invalid] });
    await assert.rejects(provider.complete([]), /Incomplete tool/);
  }

  console.log('GPT-6 KODE provider tests passed: Responses API routing, tool input/output, and streaming adaptation.');
} finally {
  globalThis.fetch = originalFetch;
}
