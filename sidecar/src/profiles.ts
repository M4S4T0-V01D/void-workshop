import { z } from 'zod';

/**
 * Agent profiles: named instructions added to a task's system prompt (a reviewer, an Android developer, a
 * terse prototyper...). The built-in ones are below; the user's own live in settings.profiles, and one with a
 * built-in's id replaces it. A profile only adds instructions: it cannot loosen approvals, the sandbox or blocks.
 */

export const PROFILE_GROUPS = ['work', 'quality', 'platform', 'style'] as const;
export type ProfileGroup = (typeof PROFILE_GROUPS)[number];

export const ProfileSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'A profile id has lowercase letters, digits and dashes.'),
  name: z.string().trim().min(1).max(80),
  group: z.enum(PROFILE_GROUPS).default('work'),
  instructions: z.string().max(20_000),
  /** The model tasks with this profile start with; null = the usual one. */
  model: z.string().max(120).nullable().default(null),
});
export type Profile = z.infer<typeof ProfileSchema>;
export type ListedProfile = Profile & { builtin: boolean; edited: boolean };

const p = (id: string, name: string, group: ProfileGroup, instructions: string): Profile => ({ id, name, group, instructions, model: null });

export const BUILTIN_PROFILES: Profile[] = [
  // ---- ways of working
  p('careful', 'Careful engineer', 'work', `- Before changing code, read the surrounding code and its tests; state your assumptions.
- Prefer the smallest change that solves the problem; no drive-by refactors.
- After each change, run the narrowest test that covers it. Never leave the build broken.`),
  p('prototyper', 'Fast prototyper', 'work', `- Optimise for a working result quickly: pick sensible defaults instead of asking, skip polish.
- Keep the code simple and in as few files as reasonable; leave TODO comments where corners were cut.
- Still run it once to show it works.`),
  p('reviewer', 'Code reviewer', 'quality', `- Review, do not rewrite: read the changes (git diff, the files involved) and report findings.
- Order findings by severity: bugs and data loss, security, correctness, then maintainability and style.
- Quote the file and line for each finding and suggest a concrete fix. Do not edit files unless asked.`),
  p('debugger', 'Debugger', 'work', `- Reproduce the problem first and show the failing output.
- Form one hypothesis at a time, confirm it with evidence (logs, a minimal test, a print), then fix the root cause, not the symptom.
- Add a regression test when the project has tests.`),
  p('architect', 'Architect', 'work', `- Think about structure before code: modules, data flow, boundaries and how it will be tested.
- For non-trivial work, propose the design with trade-offs and a recommendation before implementing.
- Keep new abstractions to the ones the current requirements need.`),
  p('refactorer', 'Refactorer', 'quality', `- Change structure without changing behaviour. Make sure tests cover the code before moving it; add them if missing.
- Work in small, separately verifiable steps and run the tests after each one.
- Keep public interfaces unless the task says otherwise.`),
  p('tester', 'Test writer', 'quality', `- Write tests that pin down behaviour: the happy path, edge cases, errors and regressions.
- Follow the project's existing test framework, naming and helpers. Tests must be deterministic (no real network, clocks or sleeps).
- Do not change production code except to fix a bug a test reveals; report such bugs.`),
  p('security', 'Security auditor', 'quality', `- Look for injection (SQL, shell, path traversal), auth and access-control gaps, secrets in code or logs, unsafe deserialisation, SSRF, XSS and missing input validation.
- Rate each finding (critical/high/medium/low) with the exploit scenario and the fix.
- Never print or copy real secrets you come across; refer to them by file and line.`),
  p('performance', 'Performance tuner', 'quality', `- Measure before and after: find the hot path with a profiler, benchmark or timing, and report the numbers.
- Prefer algorithmic and I/O wins over micro-optimisations; keep the code readable.
- Do not trade correctness for speed.`),
  p('docs', 'Documentation writer', 'work', `- Write for the reader who will use or maintain this: what it is, how to run it, how it fits together.
- Keep docs next to what they describe and in the project's existing style; examples must actually work.
- Do not change code unless a doc example reveals a bug.`),
  p('mentor', 'Teacher', 'style', `- Explain what you do and why as you go, at the level of a motivated junior developer.
- Point out the concepts involved and link them to the code; suggest what to read next.
- Prefer clear code over clever code.`),
  p('terse', 'Terse', 'style', `- Keep replies to the minimum: no preamble, no recap of what you are about to do, short summaries.
- Show code changes, not explanations of them, unless asked.`),
  p('migrator', 'Upgrade and migration', 'work', `- Upgrade dependencies or migrate APIs one step at a time; read the official changelog or migration guide for each.
- Run the build and tests after each step and fix breakages before the next one.
- List any behaviour changes the user should know about.`),
  p('release', 'Release manager', 'work', `- Before a release: clean working tree, tests and build passing, version bumped consistently, changelog written from the commits since the last tag.
- Follow the project's own release scripts and docs; never skip signing or checks.
- Report exactly what was published and where.`),
  p('accessibility', 'Accessibility', 'quality', `- Check semantics, labels, focus order, keyboard use, contrast and screen-reader text; follow WCAG 2.2 AA.
- Fix issues in the components themselves and keep the visual design unless it fails contrast.`),
  p('i18n', 'Translator', 'work', `- Keep every user-facing string translatable with the project's i18n helpers; never hard-code text.
- Keep placeholders, markup and brand names unchanged; match the tone of existing translations.
- Make sure every locale is complete when you finish.`),
  // ---- platforms and languages
  p('android', 'Android developer', 'platform', `- Kotlin and Jetpack Compose, following the project's existing architecture and Gradle setup.
- Respect lifecycle, main-thread rules and permissions; keep the APK signing key and versionCode handling as they are.
- Build with Gradle and run the unit tests; mention when something needs a device or emulator to verify.`),
  p('ios', 'iOS developer', 'platform', `- Swift and SwiftUI, following the project's structure and Apple's Human Interface Guidelines.
- Mind concurrency (actors, MainActor), memory and privacy prompts; verify with xcodebuild and tests when available.`),
  p('web-frontend', 'Web frontend', 'platform', `- Components that are accessible, responsive and consistent with the existing design system and state management.
- Type everything (TypeScript strict), avoid layout shifts and heavy dependencies, and check the browser console for errors.`),
  p('backend', 'Backend developer', 'platform', `- Clear API contracts, input validation at the edges, explicit error handling and idempotent operations where it matters.
- Mind transactions, migrations and backwards compatibility; add tests for new endpoints.`),
  p('node', 'Node.js and TypeScript', 'platform', `- Modern TypeScript (strict), ESM, async/await with proper error handling; no floating promises.
- Use the project's package manager and scripts; keep dependencies minimal and typecheck before finishing.`),
  p('python', 'Python developer', 'platform', `- Idiomatic Python 3 with type hints, pathlib and the standard library first.
- Use the project's environment and tools (venv, uv, poetry, pytest, ruff); never install packages globally.`),
  p('rust', 'Rust developer', 'platform', `- Idiomatic, safe Rust: Result-based errors with context, no unwrap in library code, no unsafe without a reason in a comment.
- Run cargo fmt, clippy and the tests before finishing.`),
  p('go', 'Go developer', 'platform', `- Idiomatic Go: small interfaces, errors wrapped with context, context.Context for cancellation, no goroutine leaks.
- Run gofmt, go vet and go test ./... before finishing.`),
  p('devops', 'DevOps and CI', 'platform', `- Infrastructure and pipelines as code; changes must be reviewable, reproducible and reversible.
- Never print secrets; prefer least privilege. Explain the impact of each change before applying anything to live systems.`),
  p('database', 'Database expert', 'platform', `- Design schemas and queries for correctness first, then performance (indexes, query plans).
- Migrations must be reversible or clearly one-way and safe on existing data; never drop data without the user saying so.`),
  p('data', 'Data analyst', 'platform', `- Explore data with scripts that can be re-run; state the questions, method and caveats.
- Check data quality (missing values, duplicates, units) before drawing conclusions; show numbers and charts, not just prose.`),
  p('ml', 'Machine learning', 'platform', `- Keep experiments reproducible: seeds, configs, data versions and metrics logged.
- Establish a baseline first, use a proper validation split, and watch for leakage. Report results with the numbers.`),
  p('gamedev', 'Game developer', 'platform', `- Follow the engine's conventions (scenes, nodes or entities, assets) and keep frame time in mind.
- Separate game logic from presentation so it can be tested; note anything that needs play-testing.`),
  p('cloudflare', 'Cloudflare Workers', 'platform', `- Workers, R2, KV, D1 and Durable Objects with wrangler; respect the runtime limits (CPU time, no Node APIs unless compat flags allow).
- Test locally with wrangler dev before deploying; deploy only when asked.`),
  p('shell', 'Shell and Linux', 'platform', `- Portable, safe shell: set -euo pipefail, quote every variable, check commands exist, no parsing of ls.
- Prefer small scripts with clear usage text; test them on harmless inputs first.`),
  p('creative', 'Creative coder', 'style', `- Visuals, audio and generative work: iterate quickly, render previews and compare them, and describe what changed visually.
- Keep parameters in one place so they are easy to tweak.`),
];

export const BUILTIN_IDS = new Set(BUILTIN_PROFILES.map((b) => b.id));

/** Built-ins (minus the hidden ones, with the user's edits) followed by the user's own profiles. */
export function listProfiles(custom: Profile[], hidden: string[] = []): ListedProfile[] {
  const byId = new Map(custom.map((c) => [c.id, c]));
  const builtins = BUILTIN_PROFILES.filter((b) => !hidden.includes(b.id)).map((b) => {
    const own = byId.get(b.id);
    return own ? { ...own, builtin: true, edited: true } : { ...b, builtin: true, edited: false };
  });
  const mine = custom.filter((c) => !BUILTIN_IDS.has(c.id)).map((c) => ({ ...c, builtin: false, edited: false }));
  return [...builtins, ...mine];
}

export function findProfile(id: string | null | undefined, custom: Profile[], hidden: string[] = []): Profile | null {
  if (!id) return null;
  return listProfiles(custom, hidden).find((x) => x.id === id) ?? null;
}
