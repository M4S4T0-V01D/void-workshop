import { describe, expect, it } from 'vitest';
import { slashMatches } from './components/Composer';
import { promptName } from './components/settings/PromptSection';

const items = [
  { name: 'review', text: 'Review it.' },
  { name: 'test', text: 'Run the tests.' },
  { name: 'pre-review', text: 'Look first.' },
];

describe('saved prompts', () => {
  it('matches a lone /word, prefixes first', () => {
    expect(slashMatches('/', items)?.map((p) => p.name)).toEqual(['review', 'test', 'pre-review']);
    expect(slashMatches('/rev', items)?.map((p) => p.name)).toEqual(['review', 'pre-review']);
    expect(slashMatches('/zzz', items)).toEqual([]);
    expect(slashMatches('/rev more', items)).toBeNull();
    expect(slashMatches('see /rev', items)).toBeNull();
  });
  it('turns a typed name into a unique slug', () => {
    expect(promptName('Fix Tests!', [])).toBe('fix-tests');
    expect(promptName('review', ['review', 'review-2'])).toBe('review-3');
    expect(promptName('  ', [])).toBe('prompt');
  });
});
