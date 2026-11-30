import path from 'node:path';
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpServer, Settings } from './settings.js';
import { APP_VERSION } from './config.js';

/** The user's enabled servers that apply to a project ([projects] empty = every project). */
export function serversFor(settings: Pick<Settings, 'mcpServers'>, root: string): McpServer[] {
  const inside = (dir: string) => {
    const rel = path.relative(path.resolve(dir), root);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  return settings.mcpServers.filter((s) => s.enabled && (s.projects.length === 0 || s.projects.some(inside)));
}

/** The runtime's config for a server. Tools always load: ToolSearch is off in Workshop. */
export function sdkConfig(s: McpServer): McpServerConfig {
  if (s.type === 'stdio') return { type: 'stdio', command: s.command, args: s.args, env: s.env, alwaysLoad: true };
  return { type: s.type, url: s.url, headers: s.headers, alwaysLoad: true } as McpServerConfig;
}

/** The server a tool name like mcp__github__create_issue belongs to (longest name wins). */
export function serverOfTool(tool: string, servers: McpServer[]): { server: McpServer; tool: string } | null {
  let best: McpServer | null = null;
  for (const s of servers) if (tool.startsWith(`mcp__${s.name}__`) && (!best || s.name.length > best.name.length)) best = s;
  return best ? { server: best, tool: tool.slice(`mcp__${best.name}__`.length) } : null;
}

export interface McpProbe {
  ok: boolean;
  server?: string;
  tools: Array<{ name: string; description: string }>;
  error?: string;
}

/** Connect to a server once and list its tools (the Test button in Settings). */
export async function probeMcp(s: McpServer, cwd: string | undefined, timeoutMs = 20_000): Promise<McpProbe> {
  const client = new Client({ name: 'void-workshop', version: APP_VERSION });
  const transport =
    s.type === 'stdio'
      ? new StdioClientTransport({ command: s.command, args: s.args, env: { ...inheritedEnv(), ...s.env }, cwd, stderr: 'pipe' })
      : s.type === 'sse'
        ? new SSEClientTransport(new URL(s.url), { requestInit: { headers: s.headers } })
        : new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: s.headers } });
  // A stdio server that fails to start usually says why on stderr; keep its last lines for the error.
  let stderr = '';
  if (transport instanceof StdioClientTransport) transport.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
  let timer: NodeJS.Timeout | undefined;
  try {
    const work = (async () => {
      await client.connect(transport);
      const { tools } = await client.listTools();
      const info = client.getServerVersion();
      return {
        ok: true,
        server: info ? `${info.name} ${info.version}` : undefined,
        tools: tools.map((t) => ({ name: t.name, description: (t.description ?? '').slice(0, 300) })),
      };
    })();
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error(`No answer within ${Math.round(timeoutMs / 1000)} s.`)), timeoutMs);
    });
    return await Promise.race([work, timeout]);
  } catch (err) {
    const said = stderr.trim().split('\n').slice(-6).join('\n');
    return { ok: false, tools: [], error: [(err as Error).message.slice(0, 500), said].filter(Boolean).join('\n') };
  } finally {
    clearTimeout(timer);
    await client.close().catch(() => undefined);
  }
}

/** What a stdio server started from the Test button sees: the usual PATH and locale, as the agent runtime gives it. */
function inheritedEnv(): Record<string, string> {
  const keep = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'XDG_RUNTIME_DIR', 'NODE_PATH'];
  const env: Record<string, string> = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k]!;
  return env;
}
