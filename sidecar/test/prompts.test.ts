import { describe, expect, it } from 'vitest';
import { BUILTIN_PROFILES, ProfileSchema, findProfile, listProfiles } from '../src/profiles.js';
import { DEFAULT_SECTIONS, authorshipPrompt, lockedSections, userPrompt, workshopPrompt } from '../src/prompts.js';

const LOCKED_SECTIONS = lockedSections({});

const base = { allowPublishCommands: false, fullAccess: false, tokenSaver: false };

describe('workshop prompt', () => {
  it('is assembled from the default sections when nothing is overridden', () => {
    const text = workshopPrompt(base);
    expect(text).toContain(LOCKED_SECTIONS.security);
    expect(text).toContain(LOCKED_SECTIONS.authorship);
    expect(text).toContain(`Workflow:\n${DEFAULT_SECTIONS.workflow}`);
    expect(text).toContain(DEFAULT_SECTIONS.efficiency);
    expect(workshopPrompt({ ...base, promptOverrides: { workflow: null, efficiency: '   ' } })).toBe(text);
  });

  it('replaces only the editable sections', () => {
    const text = workshopPrompt({ ...base, promptOverrides: { workflow: 'W!', efficiency: 'E!' } });
    expect(text).toContain('Workflow:\nW!');
    expect(text).toContain('E!');
    expect(text).not.toContain(DEFAULT_SECTIONS.workflow);
    expect(text).not.toContain(DEFAULT_SECTIONS.efficiency);
    expect(text).toContain(LOCKED_SECTIONS.security);
    expect(text).toContain(LOCKED_SECTIONS.authorship);
  });

  it('names the author from Settings in the authorship rule', () => {
    expect(authorshipPrompt({ authorName: '  ' })).toBe(LOCKED_SECTIONS.authorship);
    const rule = authorshipPrompt({ authorName: 'Ada Lovelace', authorEmail: 'ada@example.com' });
    expect(rule).toContain('The author is Ada Lovelace <ada@example.com>.');
    expect(rule).toContain('Never put a model name');
    expect(workshopPrompt({ ...base, authorName: 'Ada Lovelace' })).toContain('The author is Ada Lovelace.');
    expect(lockedSections({ authorName: 'Ada Lovelace' }).authorship).toContain('Ada Lovelace');
  });

  it('adds the user prompt in order and nothing when empty', () => {
    expect(userPrompt({ global: '  ', project: '' })).toBe('');
    const text = userPrompt({ profile: { name: 'P', instructions: 'pi' }, global: 'gi', project: 'ji' });
    expect(text.indexOf('Agent profile "P"')).toBeLessThan(text.indexOf('gi'));
    expect(text.indexOf('gi')).toBeLessThan(text.indexOf('ji'));
    expect(text).toContain('only the security and authorship rules above take precedence');
  });
});

describe('profiles', () => {
  it('has dozens of valid built-ins with unique ids', () => {
    expect(BUILTIN_PROFILES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(BUILTIN_PROFILES.map((p) => p.id)).size).toBe(BUILTIN_PROFILES.length);
    for (const p of BUILTIN_PROFILES) expect(ProfileSchema.parse(p)).toEqual(p);
  });

  it('lets own profiles replace built-ins, hides hidden ones and lists own ones last', () => {
    const mine = [
      { id: 'terse', name: 'Short', group: 'style' as const, instructions: 'x', model: null },
      { id: 'zz', name: 'Z', group: 'work' as const, instructions: 'z', model: null },
    ];
    const list = listProfiles(mine, ['careful']);
    expect(list.find((p) => p.id === 'careful')).toBeUndefined();
    expect(list.find((p) => p.id === 'terse')).toMatchObject({ name: 'Short', builtin: true, edited: true });
    expect(list.at(-1)).toMatchObject({ id: 'zz', builtin: false });
    expect(list.filter((p) => p.id === 'terse')).toHaveLength(1);
    expect(findProfile('careful', mine, ['careful'])).toBeNull();
    expect(findProfile('', mine)).toBeNull();
    expect(findProfile('zz', mine)?.name).toBe('Z');
  });

  it('rejects bad ids', () => {
    expect(() => ProfileSchema.parse({ id: 'Bad Id', name: 'x', instructions: '' })).toThrow();
  });
});
