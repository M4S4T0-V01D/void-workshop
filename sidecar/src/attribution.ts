/**
 * AI or tool attribution the agent must never add (see the authorship rule in prompts.ts): co-author trailers
 * naming an AI, "Generated with Claude Code" lines and Anthropic's noreply address. Mentioning Claude is fine;
 * signing work with it is not.
 */
const AI = String.raw`(?:claude|anthropic|copilot|chatgpt|openai|gpt-?\d|gemini|cursor|codex|\bai\b|assistant)`;
const PATTERNS: Array<[RegExp, string]> = [
  [new RegExp(String.raw`co-authored-by:[^\n]*${AI}`, 'i'), 'a Co-Authored-By trailer naming an AI'],
  [/noreply@anthropic\.com/i, "Anthropic's noreply address"],
  [/generated (?:with|by|using) \[?(?:claude|an? ai\b)/i, 'a "Generated with" AI line'],
  [/🤖\s*generated/i, 'a "Generated with" AI line'],
];

/** What attribution `text` adds, or null. */
export function findAttribution(text: string): string | null {
  for (const [re, what] of PATTERNS) if (re.test(text)) return what;
  return null;
}

/** The text a tool call would write or run: shell commands, new file contents and edits. */
export function attributionInToolCall(tool: string, input: Record<string, unknown>): string | null {
  const parts: unknown[] =
    tool === 'Bash'
      ? [input.command]
      : tool === 'Write'
        ? [input.content]
        : tool === 'Edit'
          ? [input.new_string]
          : tool === 'MultiEdit' && Array.isArray(input.edits)
            ? input.edits.map((e) => (e as { new_string?: unknown }).new_string)
            : [];
  for (const p of parts) {
    if (typeof p !== 'string') continue;
    const found = findAttribution(p);
    if (found) return found;
  }
  return null;
}
