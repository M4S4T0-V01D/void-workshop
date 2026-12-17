import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { Gateway, StreamTranslator, fromChatResponse, toChatRequest } from '../src/gateway.js';

let upstream: http.Server | null = null;
let gateway: Gateway | null = null;

async function fakeUpstream(handler: (body: Record<string, unknown>, req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<string> {
  upstream = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => handler(JSON.parse(data || '{}'), req, res));
  });
  await new Promise<void>((r) => upstream!.listen(0, '127.0.0.1', () => r()));
  return `http://127.0.0.1:${(upstream!.address() as AddressInfo).port}`;
}

afterEach(async () => {
  gateway?.close();
  gateway = null;
  if (upstream) await new Promise((r) => upstream!.close(r));
  upstream = null;
});

describe('request translation', () => {
  it('maps system, text, tool calls, tool results and images', () => {
    const out = toChatRequest(
      {
        model: 'gpt-x',
        max_tokens: 1000,
        system: [{ type: 'text', text: 'Be brief.' }],
        tools: [
          { name: 'Read', description: 'Read a file', input_schema: { type: 'object', properties: { path: { type: 'string' } } } },
          { type: 'web_search_20250305', name: 'web_search' },
        ],
        messages: [
          { role: 'user', content: 'Open a.txt' },
          {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'hmm', signature: 'sig' },
              { type: 'text', text: 'Reading it.' },
              { type: 'tool_use', id: 'call_1', name: 'Read', input: { path: 'a.txt' } },
            ],
          },
          {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: 'call_1', content: [{ type: 'text', text: 'hello' }] },
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
              { type: 'text', text: 'What is this?' },
            ],
          },
        ],
      },
      'openai',
    );
    expect(out.max_completion_tokens).toBe(1000);
    expect(out.tools).toEqual([
      { type: 'function', function: { name: 'Read', description: 'Read a file', parameters: { type: 'object', properties: { path: { type: 'string' } } } } },
    ]);
    const msgs = out.messages as Array<Record<string, unknown>>;
    expect(msgs[0]).toEqual({ role: 'system', content: 'Be brief.' });
    expect(msgs[1]).toEqual({ role: 'user', content: 'Open a.txt' });
    expect(msgs[2]).toEqual({
      role: 'assistant',
      content: 'Reading it.',
      tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'Read', arguments: '{"path":"a.txt"}' } }],
    });
    expect(msgs[3]).toEqual({ role: 'tool', tool_call_id: 'call_1', content: 'hello' });
    expect(msgs[4]).toEqual({
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
        { type: 'text', text: 'What is this?' },
      ],
    });
  });

  it('uses max_tokens for xAI and maps tool_choice', () => {
    const out = toChatRequest(
      { model: 'grok', max_tokens: 50, tool_choice: { type: 'any' }, tools: [{ name: 'Bash', input_schema: { type: 'object' } }], messages: [] },
      'xai',
    );
    expect(out.max_tokens).toBe(50);
    expect(out.tool_choice).toBe('required');
  });
});

describe('response translation', () => {
  it('turns a complete answer into an Anthropic message', () => {
    const msg = fromChatResponse(
      {
        choices: [{ finish_reason: 'tool_calls', message: { content: 'ok', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'Bash', arguments: '{"command":"ls"}' } }] } }],
        usage: { prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 40 } },
      },
      'gpt-x',
    );
    expect(msg.content).toEqual([
      { type: 'text', text: 'ok' },
      { type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'ls' } },
    ]);
    expect(msg.stop_reason).toBe('tool_use');
    expect(msg.usage).toEqual({ input_tokens: 60, output_tokens: 5, cache_read_input_tokens: 40, cache_creation_input_tokens: 0 });
  });

  it('streams text then a tool call as separate blocks', () => {
    const tr = new StreamTranslator('gpt-x');
    const events = [
      ...tr.start(),
      ...tr.chunk({ choices: [{ delta: { content: 'Hi' } }] }),
      ...tr.chunk({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'Bash', arguments: '{"comm' } }] } }] }),
      ...tr.chunk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'and":"ls"}' } }] }, finish_reason: 'tool_calls' }] }),
      ...tr.chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 3 } }),
      ...tr.end(),
    ];
    expect(events.map((e) => e[0])).toEqual([
      'message_start',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'content_block_start',
      'content_block_delta',
      'content_block_delta',
      'content_block_stop',
      'message_delta',
      'message_stop',
    ]);
    expect((events[4]![1] as { content_block: unknown }).content_block).toMatchObject({ type: 'tool_use', id: 'c1', name: 'Bash' });
    expect((events[8]![1] as { delta: { stop_reason: string }; usage: { output_tokens: number } }).delta.stop_reason).toBe('tool_use');
    expect((events[8]![1] as { usage: { output_tokens: number } }).usage.output_tokens).toBe(3);
  });
});

describe('gateway server', () => {
  it('rejects requests without its token and never forwards them', async () => {
    let hits = 0;
    const base = await fakeUpstream((_b, _q, res) => {
      hits++;
      res.end('{}');
    });
    gateway = new Gateway({ keyFor: async () => 'sk-real', upstream: { openai: base } });
    const url = await gateway.baseUrl('openai');
    const r = await fetch(`${url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': 'wrong' }, body: '{}' });
    expect(r.status).toBe(401);
    expect(hits).toBe(0);
  });

  it('adds the real key upstream and streams the answer back as Anthropic events', async () => {
    let auth = '';
    let sent: Record<string, unknown> = {};
    const base = await fakeUpstream((body, req, res) => {
      auth = String(req.headers.authorization);
      sent = body;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
    gateway = new Gateway({ keyFor: async (p) => (p === 'xai' ? 'xai-real' : null), upstream: { xai: base } });
    const url = await gateway.baseUrl('xai');
    const r = await fetch(`${url}/v1/messages?beta=true`, {
      method: 'POST',
      headers: { 'x-api-key': gateway.token, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'grok-4', stream: true, max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(auth).toBe('Bearer xai-real');
    expect(sent.model).toBe('grok-4');
    expect(text).toContain('"text_delta","text":"Hello"');
    expect(text).toContain('"stop_reason":"end_turn"');
    expect(text.trim().endsWith('data: {"type":"message_stop"}')).toBe(true);
  });

  it('reports a missing key and upstream errors in the Anthropic error shape', async () => {
    const base = await fakeUpstream((_b, _q, res) => {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'The model `nope` does not exist' } }));
    });
    let key: string | null = null;
    gateway = new Gateway({ keyFor: async () => key, upstream: { openai: base } });
    const url = await gateway.baseUrl('openai');
    const post = () =>
      fetch(`${url}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': gateway!.token },
        body: JSON.stringify({ model: 'nope', messages: [{ role: 'user', content: 'hi' }] }),
      });
    let r = await post();
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: { message: string } }).error.message).toMatch(/No OpenAI API key/);
    key = 'sk-proj-x';
    r = await post();
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ type: 'error', error: { type: 'not_found_error', message: 'OpenAI: The model `nope` does not exist' } });
  });
});
