import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { probeMcp, sdkConfig, serverOfTool, serversFor } from '../src/mcp.js';
import { McpServerSchema, SettingsSchema, type McpServer } from '../src/settings.js';

const server = (over: Partial<McpServer>): McpServer => ({
  name: 'docs',
  enabled: true,
  type: 'stdio',
  command: process.execPath,
  args: [],
  env: {},
  url: '',
  headers: {},
  projects: [],
  autoApprove: false,
  ...over,
});

describe('MCP servers', () => {
  it('apply to every project or only the listed folders, when enabled', () => {
    const list = [server({ name: 'all' }), server({ name: 'off', enabled: false }), server({ name: 'mine', projects: ['/home/u/code'] })];
    expect(serversFor({ mcpServers: list }, '/home/u/code/app').map((s) => s.name)).toEqual(['all', 'mine']);
    expect(serversFor({ mcpServers: list }, '/home/u/code').map((s) => s.name)).toEqual(['all', 'mine']);
    expect(serversFor({ mcpServers: list }, '/home/u/codex').map((s) => s.name)).toEqual(['all']);
  });

  it('map tool names to the longest matching server', () => {
    const list = [server({ name: 'git' }), server({ name: 'git_hub' })];
    expect(serverOfTool('mcp__git_hub__issue', list)).toMatchObject({ server: { name: 'git_hub' }, tool: 'issue' });
    expect(serverOfTool('mcp__git__log', list)).toMatchObject({ server: { name: 'git' }, tool: 'log' });
    expect(serverOfTool('mcp__other__x', list)).toBeNull();
    expect(serverOfTool('Bash', list)).toBeNull();
  });

  it('always load their tools and validate their settings', () => {
    expect(sdkConfig(server({ args: ['a'] }))).toMatchObject({ type: 'stdio', args: ['a'], alwaysLoad: true });
    expect(sdkConfig(server({ type: 'http', url: 'https://x.dev/mcp' }))).toMatchObject({ type: 'http', url: 'https://x.dev/mcp', alwaysLoad: true });
    expect(McpServerSchema.safeParse(server({ command: ' ' })).success).toBe(false);
    expect(McpServerSchema.safeParse(server({ type: 'sse', url: 'file:///etc' })).success).toBe(false);
    expect(McpServerSchema.safeParse(server({ name: 'Bad Name' })).success).toBe(false);
    const shape = SettingsSchema.shape.mcpServers;
    expect(shape.safeParse([server({}), server({})]).success).toBe(false);
    expect(shape.safeParse([server({ name: 'workshop' })]).success).toBe(false);
  });

  it('lists the tools of a stdio server, and reports one that fails', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'void-mcp-'));
    const sdk = fileURLToPath(new URL('../node_modules/@modelcontextprotocol/sdk', import.meta.url));
    const script = path.join(dir, 'server.mjs');
    fs.writeFileSync(
      script,
      `import { McpServer } from ${JSON.stringify(path.join(sdk, 'dist/esm/server/mcp.js'))};
import { StdioServerTransport } from ${JSON.stringify(path.join(sdk, 'dist/esm/server/stdio.js'))};
const s = new McpServer({ name: 'demo', version: '1.0.0' });
s.registerTool('hello', { description: 'Say hello' }, async () => ({ content: [{ type: 'text', text: 'hi' }] }));
await s.connect(new StdioServerTransport());
`,
    );
    const ok = await probeMcp(server({ args: [script] }), dir);
    expect(ok).toMatchObject({ ok: true, server: 'demo 1.0.0', tools: [{ name: 'hello', description: 'Say hello' }] });
    const bad = await probeMcp(server({ command: path.join(dir, 'missing') }), dir, 5000);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
    // What a crashing server printed comes along with the error.
    fs.writeFileSync(path.join(dir, 'crash.mjs'), "console.error('needs GITHUB_TOKEN'); process.exit(1);");
    const crash = await probeMcp(server({ args: [path.join(dir, 'crash.mjs')] }), dir, 5000);
    expect(crash.error).toContain('needs GITHUB_TOKEN');
    fs.rmSync(dir, { recursive: true, force: true });
  }, 30_000);
});
