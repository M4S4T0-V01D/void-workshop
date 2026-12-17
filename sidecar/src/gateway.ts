import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { log } from './log.js';

/**
 * Local gateway that lets the agent runtime (which speaks the Anthropic Messages API) use providers that only
 * offer the OpenAI Chat Completions API: OpenAI (ChatGPT models) and xAI (Grok).
 *
 * The runtime is pointed at http://127.0.0.1:<port>/<provider> with a random per-process token as its "API key".
 * The gateway checks that token, translates each request, adds the provider's real key (read from the key store
 * per request, never handed to the runtime) and translates the answer back, streamed or not.
 */

export const GATEWAY_PROVIDERS = ['openai', 'xai'] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

export const UPSTREAM_BASE: Record<GatewayProvider, string> = {
  openai: 'https://api.openai.com/v1',
  xai: 'https://api.x.ai/v1',
};

/** The provider's name in messages. */
export const GATEWAY_LABEL: Record<GatewayProvider, string> = { openai: 'OpenAI', xai: 'xAI' };

export function isGatewayProvider(p: string): p is GatewayProvider {
  return (GATEWAY_PROVIDERS as readonly string[]).includes(p);
}

/** Requests larger than this are refused (images are sent inline as base64). */
const MAX_BODY_BYTES = 64 * 1024 * 1024;

// ---- Anthropic shapes (only the parts the runtime sends) ------------------------------------

type Block = Record<string, unknown> & { type: string };
interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | Block[];
}
export interface AnthropicRequest {
  model: string;
  messages: AnthropicMessage[];
  system?: string | Block[];
  max_tokens?: number;
  tools?: Array<Record<string, unknown>>;
  tool_choice?: { type: string; name?: string };
  stream?: boolean;
}

// ---- OpenAI shapes ----------------------------------------------------------------------

type ChatPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ChatPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };
interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b: Block) => (b.type === 'text' ? String(b.text ?? '') : b.type === 'image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n');
}

function imagePart(b: Block): ChatPart | null {
  const src = b.source as { type?: string; media_type?: string; data?: string; url?: string } | undefined;
  if (src?.type === 'base64' && src.data) return { type: 'image_url', image_url: { url: `data:${src.media_type ?? 'image/png'};base64,${src.data}` } };
  if (src?.type === 'url' && src.url) return { type: 'image_url', image_url: { url: src.url } };
  return null;
}

/** Translate an Anthropic Messages request into a Chat Completions request for [provider]. */
export function toChatRequest(req: AnthropicRequest, provider: GatewayProvider): Record<string, unknown> {
  const messages: ChatMessage[] = [];
  const system = textOf(req.system);
  if (system) messages.push({ role: 'system', content: system });

  for (const m of req.messages ?? []) {
    const blocks: Block[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? []);
    if (m.role === 'assistant') {
      const text = blocks
        .filter((b) => b.type === 'text')
        .map((b) => String(b.text ?? ''))
        .join('');
      const calls: ToolCall[] = blocks
        .filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: String(b.id), type: 'function', function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) } }));
      // Thinking blocks carry Anthropic signatures; other providers cannot use them.
      if (!text && !calls.length) continue;
      messages.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // Tool results must directly follow the assistant message that called the tools, before any user text.
    const parts: ChatPart[] = [];
    const images: ChatPart[] = [];
    for (const b of blocks) {
      if (b.type === 'tool_result') {
        const inner = typeof b.content === 'string' ? [{ type: 'text', text: b.content } as Block] : ((b.content as Block[] | undefined) ?? []);
        let text = textOf(inner);
        if (b.is_error) text = `Error: ${text}`;
        messages.push({ role: 'tool', tool_call_id: String(b.tool_use_id), content: text || '(no output)' });
        // Chat Completions tool messages are text only: pictures go in the user message that follows.
        for (const ib of inner) if (ib.type === 'image') images.push(imagePart(ib) ?? { type: 'text', text: '[image]' });
      } else if (b.type === 'text') {
        if (String(b.text ?? '')) parts.push({ type: 'text', text: String(b.text) });
      } else if (b.type === 'image') {
        const p = imagePart(b);
        if (p) parts.push(p);
      } else if (b.type === 'document') {
        const src = b.source as { type?: string; data?: string } | undefined;
        if (src?.type === 'text' && src.data) parts.push({ type: 'text', text: src.data });
      }
    }
    const all = [...images, ...parts];
    if (!all.length) continue;
    messages.push({ role: 'user', content: all.every((p) => p.type === 'text') ? all.map((p) => (p as { text: string }).text).join('\n') : all });
  }

  // Only custom (function) tools translate; Anthropic server tools such as web search have no equivalent here.
  const tools = (req.tools ?? [])
    .filter((t) => (t.type === undefined || t.type === 'custom') && typeof t.name === 'string')
    .map((t) => ({
      type: 'function',
      function: { name: t.name, ...(t.description ? { description: t.description } : {}), parameters: t.input_schema ?? { type: 'object', properties: {} } },
    }));

  const out: Record<string, unknown> = { model: req.model, messages };
  if (tools.length) {
    out.tools = tools;
    const tc = req.tool_choice;
    if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'tool' && tc.name) out.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc?.type === 'none') out.tool_choice = 'none';
  }
  // OpenAI's reasoning models only accept max_completion_tokens; xAI accepts max_tokens.
  if (req.max_tokens) out[provider === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = req.max_tokens;
  if (req.stream) {
    out.stream = true;
    out.stream_options = { include_usage: true };
  }
  return out;
}

const STOP_REASON: Record<string, string> = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', function_call: 'tool_use', content_filter: 'refusal' };

function usageOf(u: ChatUsage | undefined): { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } {
  const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    input_tokens: Math.max(0, (u?.prompt_tokens ?? 0) - cached),
    output_tokens: u?.completion_tokens ?? 0,
    cache_read_input_tokens: cached,
    cache_creation_input_tokens: 0,
  };
}

function parseArgs(s: string): unknown {
  try {
    const v = JSON.parse(s || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

const msgId = () => `msg_${crypto.randomBytes(12).toString('hex')}`;

/** Translate a complete Chat Completions answer into an Anthropic message. */
export function fromChatResponse(res: Record<string, unknown>, model: string): Record<string, unknown> {
  const choice = (res.choices as Array<Record<string, unknown>> | undefined)?.[0] ?? {};
  const msg = (choice.message as { content?: string | null; tool_calls?: ToolCall[] } | undefined) ?? {};
  const content: Block[] = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  for (const c of msg.tool_calls ?? []) content.push({ type: 'tool_use', id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) });
  const finish = String(choice.finish_reason ?? 'stop');
  return {
    id: msgId(),
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: msg.tool_calls?.length ? 'tool_use' : (STOP_REASON[finish] ?? 'end_turn'),
    stop_sequence: null,
    usage: usageOf(res.usage as ChatUsage | undefined),
  };
}

/**
 * Turns Chat Completions stream chunks into Anthropic stream events. Text and each tool call become their own
 * content block; a block is closed as soon as another one starts.
 */
export class StreamTranslator {
  private index = -1;
  private open: { kind: 'text' } | { kind: 'tool'; slot: number } | null = null;
  private readonly toolBlocks = new Map<number, number>();
  private finish: string | null = null;
  private usage: ChatUsage | undefined;
  private sawTool = false;

  constructor(private readonly model: string) {}

  start(): Array<[string, unknown]> {
    return [
      [
        'message_start',
        {
          type: 'message_start',
          message: {
            id: msgId(),
            type: 'message',
            role: 'assistant',
            model: this.model,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          },
        },
      ],
    ];
  }

  private close(out: Array<[string, unknown]>): void {
    if (!this.open) return;
    out.push(['content_block_stop', { type: 'content_block_stop', index: this.index }]);
    this.open = null;
  }

  chunk(c: Record<string, unknown>): Array<[string, unknown]> {
    const out: Array<[string, unknown]> = [];
    if (c.usage) this.usage = c.usage as ChatUsage;
    const choice = (c.choices as Array<Record<string, unknown>> | undefined)?.[0];
    if (!choice) return out;
    const delta = (choice.delta as { content?: string | null; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> }) ?? {};
    if (delta.content) {
      if (this.open?.kind !== 'text') {
        this.close(out);
        this.index++;
        this.open = { kind: 'text' };
        out.push(['content_block_start', { type: 'content_block_start', index: this.index, content_block: { type: 'text', text: '' } }]);
      }
      out.push(['content_block_delta', { type: 'content_block_delta', index: this.index, delta: { type: 'text_delta', text: delta.content } }]);
    }
    for (const tc of delta.tool_calls ?? []) {
      const slot = tc.index ?? 0;
      if (!this.toolBlocks.has(slot)) {
        this.close(out);
        this.index++;
        this.toolBlocks.set(slot, this.index);
        this.open = { kind: 'tool', slot };
        this.sawTool = true;
        out.push([
          'content_block_start',
          {
            type: 'content_block_start',
            index: this.index,
            content_block: { type: 'tool_use', id: tc.id ?? `call_${crypto.randomBytes(8).toString('hex')}`, name: tc.function?.name ?? '', input: {} },
          },
        ]);
      }
      const args = tc.function?.arguments;
      // Providers stream one tool call at a time, so argument pieces belong to the open block.
      if (args && this.open?.kind === 'tool' && this.open.slot === slot)
        out.push(['content_block_delta', { type: 'content_block_delta', index: this.index, delta: { type: 'input_json_delta', partial_json: args } }]);
    }
    if (choice.finish_reason) this.finish = String(choice.finish_reason);
    return out;
  }

  end(): Array<[string, unknown]> {
    const out: Array<[string, unknown]> = [];
    this.close(out);
    const stop = this.sawTool ? 'tool_use' : (STOP_REASON[this.finish ?? 'stop'] ?? 'end_turn');
    out.push(['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: usageOf(this.usage) }]);
    out.push(['message_stop', { type: 'message_stop' }]);
    return out;
  }
}

/** Anthropic error type for an upstream HTTP status, so the runtime reacts as it would to the Anthropic API. */
export function errorType(status: number): string {
  if (status === 401) return 'authentication_error';
  if (status === 403) return 'permission_error';
  if (status === 404) return 'not_found_error';
  if (status === 413) return 'request_too_large';
  if (status === 429) return 'rate_limit_error';
  if (status >= 500) return 'api_error';
  return 'invalid_request_error';
}

function upstreamMessage(body: string, status: number, provider: GatewayProvider): string {
  const name = GATEWAY_LABEL[provider];
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string };
    const m = typeof j.error === 'string' ? j.error : j.error?.message;
    if (m) return `${name}: ${m}`;
  } catch {
    /* not JSON */
  }
  return `${name} answered ${status}.`;
}

export interface GatewayOptions {
  /** The provider's API key, read when a request arrives; null when none is stored. */
  keyFor: (provider: GatewayProvider) => Promise<string | null>;
  fetchFn?: typeof fetch;
  /** Tests point the gateway at a fake upstream. */
  upstream?: Partial<Record<GatewayProvider, string>>;
}

export class Gateway {
  /** What the runtime sends as its API key; it only ever reaches this gateway. */
  readonly token = `vw-gw-${crypto.randomBytes(24).toString('hex')}`;
  private server: http.Server | null = null;
  private starting: Promise<string> | null = null;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly opts: GatewayOptions) {
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  /** Base URL for [provider] (starts the server on first use). */
  async baseUrl(provider: GatewayProvider): Promise<string> {
    this.starting ??= new Promise<string>((resolve, reject) => {
      const server = http.createServer((req, res) => void this.handle(req, res));
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
      });
    });
    return `${await this.starting}/${provider}`;
  }

  close(): void {
    this.server?.close();
    this.server = null;
    this.starting = null;
  }

  private authorized(req: http.IncomingMessage): boolean {
    const given = String(req.headers['x-api-key'] ?? '') || String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const a = Buffer.from(given);
    const b = Buffer.from(this.token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const fail = (status: number, message: string) => {
      if (res.headersSent) return void res.end();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type: 'error', error: { type: errorType(status), message } }));
    };
    try {
      if (!this.authorized(req)) return fail(401, 'Invalid gateway token.');
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const m = /^\/(openai|xai)\/v1\/messages(\/count_tokens)?$/.exec(url.pathname);
      if (!m || req.method !== 'POST') return fail(404, `Not found: ${url.pathname}`);
      const provider = m[1] as GatewayProvider;
      const body = await readBody(req);
      const parsed = JSON.parse(body) as AnthropicRequest;
      // Neither provider counts tokens for us; a rough estimate is enough for the runtime's context meter.
      if (m[2]) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return void res.end(JSON.stringify({ input_tokens: Math.ceil(body.length / 4) }));
      }
      const key = await this.opts.keyFor(provider);
      if (!key) return fail(401, `No ${GATEWAY_LABEL[provider]} API key is stored. Add one in Settings → Model.`);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      const upstream = await this.fetchFn(`${this.opts.upstream?.[provider] ?? UPSTREAM_BASE[provider]}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(toChatRequest(parsed, provider)),
        signal: abort.signal,
      });
      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        const message = upstreamMessage(text, upstream.status, provider);
        log.warn(`gateway: ${provider} ${upstream.status}: ${message.slice(0, 300)}`);
        // A missing model reads like Anthropic's, so the runtime reports it the same way.
        return fail(upstream.status === 404 || /model.*(not exist|not found|does not have access)/i.test(message) ? 404 : upstream.status, message);
      }
      if (!parsed.stream) {
        const json = (await upstream.json()) as Record<string, unknown>;
        res.writeHead(200, { 'content-type': 'application/json' });
        return void res.end(JSON.stringify(fromChatResponse(json, parsed.model)));
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const tr = new StreamTranslator(parsed.model);
      const send = (events: Array<[string, unknown]>) => {
        for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      send(tr.start());
      await readSse(upstream, (data) => {
        if (data === '[DONE]') return;
        try {
          send(tr.chunk(JSON.parse(data) as Record<string, unknown>));
        } catch {
          /* skip a malformed chunk */
        }
      });
      send(tr.end());
      res.end();
    } catch (err) {
      if ((err as Error).name === 'AbortError') return void res.end();
      log.warn(`gateway: ${(err as Error).message}`);
      if (res.headersSent) {
        res.write(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: (err as Error).message } })}\n\n`);
        return void res.end();
      }
      fail(err instanceof SyntaxError ? 400 : 502, (err as Error).message);
    }
  }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request too large.'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readSse(res: Response, onData: (data: string) => void): Promise<void> {
  if (!res.body) return;
  const decoder = new TextDecoder();
  let buf = '';
  for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(piece, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, '');
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  if (buf.startsWith('data:')) onData(buf.slice(5).trim());
}
