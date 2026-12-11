import { describe, expect, it } from 'vitest';
import { attributionInToolCall, findAttribution } from '../src/attribution.js';

// Built from parts so this file itself is not attribution.
const trailer = (who: string) => 'Co-' + 'Authored-By: ' + who;

describe('AI attribution', () => {
  it('finds AI co-author trailers, generated-with lines and the noreply address', () => {
    expect(findAttribution(`fix\n\n${trailer('Claude <x@y.z>')}`)).toMatch(/Co-Authored-By/);
    expect(findAttribution(trailer('GitHub Copilot'))).not.toBeNull();
    expect(findAttribution('Gener' + 'ated with [Claude Code](https://claude.com)')).not.toBeNull();
    expect(findAttribution('🤖 Gener' + 'ated with something')).not.toBeNull();
    expect(findAttribution('x <noreply@' + 'anthropic.com>')).not.toBeNull();
  });

  it('leaves people and plain mentions alone', () => {
    expect(findAttribution(trailer('Kai Talbot <kai@example.com>'))).toBeNull();
    expect(findAttribution('Add a Claude model picker')).toBeNull();
    expect(findAttribution('Never put "Co-Authored-By" in commits')).toBeNull();
  });

  it('checks commands, new files and edits only', () => {
    const msg = `git commit -m "fix" -m "${trailer('Claude')}"`;
    expect(attributionInToolCall('Bash', { command: msg })).not.toBeNull();
    expect(attributionInToolCall('Write', { file_path: 'a', content: trailer('Claude') })).not.toBeNull();
    expect(attributionInToolCall('Edit', { file_path: 'a', old_string: trailer('Claude'), new_string: '' })).toBeNull();
    expect(attributionInToolCall('MultiEdit', { edits: [{ new_string: trailer('ChatGPT') }] })).not.toBeNull();
    expect(attributionInToolCall('Read', { file_path: trailer('Claude') })).toBeNull();
  });
});
