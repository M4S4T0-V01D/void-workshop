import { msg, t } from './i18n';
import type { ListedProfile, Profile, ProfileGroup } from './types';

/** The built-in profiles' names in the window's language (their instructions stay in English: they go to the model). */
const BUILTIN_NAMES: Record<string, string> = {
  careful: msg('Careful engineer'),
  prototyper: msg('Fast prototyper'),
  reviewer: msg('Code reviewer'),
  debugger: msg('Debugger'),
  architect: msg('Architect'),
  refactorer: msg('Refactorer'),
  tester: msg('Test writer'),
  security: msg('Security auditor'),
  performance: msg('Performance tuner'),
  docs: msg('Documentation writer'),
  mentor: msg('Teacher'),
  terse: msg('Terse'),
  migrator: msg('Upgrade and migration'),
  release: msg('Release manager'),
  accessibility: msg('Accessibility'),
  i18n: msg('Translator'),
  android: msg('Android developer'),
  ios: msg('iOS developer'),
  'web-frontend': msg('Web frontend'),
  backend: msg('Backend developer'),
  node: msg('Node.js and TypeScript'),
  python: msg('Python developer'),
  rust: msg('Rust developer'),
  go: msg('Go developer'),
  devops: msg('DevOps and CI'),
  database: msg('Database expert'),
  data: msg('Data analyst'),
  ml: msg('Machine learning'),
  gamedev: msg('Game developer'),
  cloudflare: msg('Cloudflare Workers'),
  shell: msg('Shell and Linux'),
  creative: msg('Creative coder'),
};

export const GROUP_LABEL: Record<ProfileGroup, string> = {
  work: msg('Ways of working'),
  quality: msg('Quality'),
  platform: msg('Platforms and languages'),
  style: msg('Style'),
};

export const PROFILE_GROUPS: ProfileGroup[] = ['work', 'quality', 'platform', 'style'];

/** A profile's name to show: built-ins the user has not renamed are translated. */
export function profileName(p: Pick<ListedProfile, 'id' | 'name'> & { builtin?: boolean }, builtins?: Profile[]): string {
  const original = builtins?.find((b) => b.id === p.id)?.name;
  if (BUILTIN_NAMES[p.id] && (p.builtin ?? true) && (original === undefined || original === p.name)) return t(BUILTIN_NAMES[p.id]!);
  return p.name;
}

/** Same as the sidecar's listProfiles: built-ins (minus hidden, with the user's edits), then the user's own. */
export function listProfiles(builtins: Profile[], custom: Profile[], hidden: string[]): ListedProfile[] {
  const byId = new Map(custom.map((c) => [c.id, c]));
  const ids = new Set(builtins.map((b) => b.id));
  return [
    ...builtins
      .filter((b) => !hidden.includes(b.id))
      .map((b) => {
        const own = byId.get(b.id);
        return own ? { ...own, builtin: true, edited: true } : { ...b, builtin: true, edited: false };
      }),
    ...custom.filter((c) => !ids.has(c.id)).map((c) => ({ ...c, builtin: false, edited: false })),
  ];
}

/** A free id for a new profile named `name`. */
export function profileId(name: string, taken: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'profile';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
