<p align="center"><img src="assets/logo.svg" width="96" alt="VOID Workshop logo"></p>

<h1 align="center">VOID Workshop</h1>

<p align="center">A local, approval-first AI coding workspace for Linux, powered by the Claude Agent SDK. Bring <b>your own Claude plan, an Anthropic, OpenAI (ChatGPT) or xAI (Grok) API key, or free local Ollama models</b>, and pick a different one for each chat.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a970ff" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-Linux-22e3ff" alt="Linux">
  <a href="https://github.com/M4S4T0-V01D/void-workshop/releases/latest"><img src="https://img.shields.io/github/v/release/M4S4T0-V01D/void-workshop?label=VOID%20Portal&color=a970ff" alt="Latest VOID Portal release"></a>
  <img src="https://img.shields.io/badge/models-Claude%20%C2%B7%20ChatGPT%20%C2%B7%20Grok%20%C2%B7%20Ollama-a970ff" alt="Claude, ChatGPT, Grok and Ollama">
  <img src="https://img.shields.io/badge/languages-13-22e3ff" alt="13 languages">
</p>

<p align="center"><a href="https://m4s4t0-v01d.github.io/void-workshop/">Website</a> · <a href="#install">Install</a> · <a href="#void-portal-your-phone-as-a-remote">VOID Portal</a> · <a href="guides/api-key.md">API key setup</a> · <a href="guides/claude-plan.md">Claude plan</a> · <a href="guides/chatgpt-grok.md">ChatGPT &amp; Grok</a> · <a href="guides/ollama.md">Ollama</a> · <a href="guides/billing.md">Billing &amp; limits</a> · <a href="guides/security.md">Security model</a> · <a href="guides/forking.md">Forking</a></p>

<p align="center"><img src="assets/hero.png" alt="VOID Workshop: your code, your key, your approval. The desktop app showing a diff awaiting approval, next to two phones running VOID Portal"></p>

---

You pick a project folder, describe a task in plain English, review the agent's plan, and approve every file change and shell command. VOID Workshop shows a diff for each edit, keeps the original of every file it touches so you can reject changes one by one, and stops itself at the spending limits you set.

<p align="center"><img src="assets/demo.gif" alt="A 20-second tour: the four modes, a diff awaiting approval, VOID Portal on three phones, a GitHub pull request, the Cloudflare panel, the token dashboard, themes and languages"></p>

Everything runs on your machine with your own account: no telemetry, no shared server, nothing from the author's setup built in. You bring the model: a Claude plan, an Anthropic, OpenAI or xAI API key, or free local models through Ollama. And if you want the phone app, you deploy your own relay in a few minutes on a free Cloudflare account.

<table>
  <tr>
    <td><img src="docs/screenshots/review.png" alt="Reviewing a change: a diff with Apply and Deny"></td>
    <td><img src="docs/screenshots/editor.png" alt="Built-in code editor with theme-aware syntax highlighting"></td>
  </tr>
  <tr>
    <td align="center">Approve each change with its diff</td>
    <td align="center">Built-in editor, highlighting follows your theme</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/models.png" alt="The model menu with Claude, ChatGPT, Grok and Ollama groups"></td>
    <td><img src="docs/screenshots/modes.png" alt="The mode picker: Ask before edits, Edit automatically, Auto and Plan mode"></td>
  </tr>
  <tr>
    <td align="center">Claude, ChatGPT, Grok or Ollama, per chat</td>
    <td align="center">Four modes, from read-only plans to Auto</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/github-pr.png" alt="GitHub panel showing a pull request"></td>
    <td><img src="docs/screenshots/cloudflare.png" alt="Cloudflare panel with Workers and Pages"></td>
  </tr>
  <tr>
    <td align="center">GitHub: pull requests, issues, runs, releases</td>
    <td align="center">Cloudflare: Workers, Pages, R2, D1 and KV</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/tokens.png" alt="Token usage dashboard for the last 30 days"></td>
    <td><img src="docs/screenshots/themes.png" alt="Theme editor with seven built-in themes"></td>
  </tr>
  <tr>
    <td align="center">Token dashboard: where the weight goes</td>
    <td align="center">Seven themes and a live colour editor</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/language.png" alt="Language picker with 13 languages"></td>
    <td><img src="docs/screenshots/welcome.png" alt="First launch: sign in with a Claude plan or an API key"></td>
  </tr>
  <tr>
    <td align="center">13 languages, right-to-left included</td>
    <td align="center">First launch: plan, API key or Ollama</td>
  </tr>
</table>

## Pick your model, per chat

| Provider | How you pay | Setup |
|---|---|---|
| **Claude** | Your Claude plan (Pro/Max) or an Anthropic Console API key | [claude-plan.md](guides/claude-plan.md), [api-key.md](guides/api-key.md) |
| **ChatGPT** | Your OpenAI API key | [chatgpt-grok.md](guides/chatgpt-grok.md) |
| **Grok** | Your xAI API key | [chatgpt-grok.md](guides/chatgpt-grok.md) |
| **Ollama** | Free, runs on your machine | [ollama.md](guides/ollama.md) |

Every chat keeps its own provider and model, so a Claude chat, a ChatGPT chat and a local Ollama chat can sit side by side. The model menu under the message box groups models by provider, and switching an idle chat continues the same conversation on the new one. Keys stay in your desktop keyring; OpenAI and xAI requests pass through a small translating gateway on `127.0.0.1`, so the agent runtime never sees those keys either.

## Highlights

- **Agent-first workflow.** A chat-style prompt box with a mode picker and a model picker, like Claude Code in VS Code. Four modes: *Ask before edits*, *Edit automatically*, *Auto* and *Plan mode* (read-only, then a plan to approve). Shift+Tab cycles them. Follow-ups continue the same SDK session; sessions can be resumed after a restart.
- **Claude, ChatGPT, Grok or Ollama, chosen per chat.** No Claude account needed: paste an OpenAI or xAI key, or run a local model, and the same agent, tools, approvals and sandbox work with it. Model lists come from each provider's Models API, never hard-coded.
- **Your Claude plan or your API key, with a switch.** Sign in with your Claude plan (Pro/Max) or use a Console API key held in the desktop Secret Service; a button under the prompt box switches between them, and when one runs out the task continues on the other. The plan login is VOID Workshop's own (your normal Claude Code login is left alone), and before each session the runtime's credential is checked: no request is sent if it isn't the one you chose.
- **Queue messages while it works.** Keep typing while the agent runs: messages wait in a queue (edit, remove or *send now*) and go out together as one message when the turn ends.
- **GitHub and Cloudflare panels.** Sign in to GitHub (device login or a token) to browse the project's pull requests, issues, workflow runs and releases, read the threads and comment without leaving the app. Paste a Cloudflare API token to see your Workers, Pages, R2 buckets, D1 databases and KV namespaces. Both tokens stay in the keyring and never reach the window or the agent.
- **Lean on tokens, quick to respond.** A token saver (on by default) that compacts at 120k tokens and trims command output, an optional cheaper model for implementing an approved plan, and a token usage dashboard (last 30 days, per model, and where the weight goes). Also a smaller tool set (~4k fewer tokens on every request), a context meter with one-click *Compact*, cache-hit rates per turn, a choice of prompt-cache lifetime, and effort and fast-mode switches in the prompt bar that apply to a running task immediately.
- **VOID Portal: your phone as a remote.** Pair the Android app with a QR code and drive VOID Workshop from anywhere through your own Cloudflare relay, end-to-end encrypted: start and queue tasks, approve changes and commands (even from the notification), switch provider, model and account, and get cosmic notification sounds when a task is done, needs you, or the PC goes offline. See [remote/README.md](remote/README.md).
- **Admin dev sessions.** Behind a password you set, let the agent work on VOID Workshop and VOID Portal themselves: fixes and whole features, a new build installed and restarted into, the task carrying on afterwards. Start and end it from the PC or the phone; ending it puts everything back to normal. Most desktop settings can also be changed from VOID Portal. See [guides/admin-dev.md](guides/admin-dev.md).
- **Reviewable changes.** Unified diff before every write; per-file accept/reject afterwards; clear *proposed → applied → tested → committed* states; external edits are detected and never silently overwritten.
- **Safe commands.** Exact command, working directory and reason shown before each run. Destructive, privilege-escalating, history-rewriting, publishing and exfiltration commands are refused outright. Agent commands run in a bubblewrap sandbox (project-only writes, no network unless you allow domains). Optional switches let Gradle/Android builds use your `~/.gradle` cache and repositories, and let `gh`, `git push` and release scripts run after you approve each one (from the PC or VOID Portal).
- **Spending controls.** Per-task and daily estimated limits (default $1 / $3), a turn cap (20) and an output-token cap; a stop button; a clear stop on credit exhaustion. Estimates are labelled as estimates. Dollar limits apply to Claude models; for ChatGPT and Grok, set a usage limit in your OpenAI or xAI account.
- **Git aware.** Branch and working-tree state, local checkpoints that never touch your branch, commits only when you click Commit, and never a push.
- **Your language.** The desktop app and VOID Portal speak the same 13 languages as the website: English, 简体中文, Español, العربية (right-to-left), Português, Français, 日本語, Русский, Deutsch, Bahasa Indonesia, 한국어, Türkçe and हिन्दी. Both ask on first start; change it any time under *Settings → Appearance & language* on the PC and *Settings → Language* in Portal. The agent answers in whatever language you write to it.
- **Themes.** Seven built-in themes (default: purple/cyan Void), a live colour editor with contrast warnings, and JSON import/export to share themes.

## Requirements

VOID Workshop is developed and tested on Arch Linux; other distributions work with the equivalent packages (WebKitGTK 4.1, GTK 3, libsoup 3, libsecret, bubblewrap).

```bash
# Arch Linux
sudo pacman -S --needed base-devel nodejs npm rust git webkit2gtk-4.1 gtk3 libsoup3 librsvg \
  libayatana-appindicator openssl libsecret bubblewrap socat ripgrep

# Debian / Ubuntu (24.04+)
sudo apt install build-essential curl git libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev \
  libayatana-appindicator3-dev libssl-dev libsecret-1-dev bubblewrap socat ripgrep
```

- Node.js ≥ 22.13 (for the built-in `node:sqlite`), Rust ≥ 1.80.
- A Secret Service provider for key storage: KWallet (KDE Plasma, `ksecretd`) or GNOME Keyring. Headless setups can use an owner-only key file instead.
- `bubblewrap` and `socat` enable the command sandbox (recommended).
- At least one model source: a Claude plan (Pro/Max), an Anthropic Console, OpenAI or xAI API account with billing, or a local [Ollama](https://ollama.com) server. See [guides/claude-plan.md](guides/claude-plan.md), [guides/chatgpt-grok.md](guides/chatgpt-grok.md) and [guides/billing.md](guides/billing.md).

## Install

```bash
git clone https://github.com/M4S4T0-V01D/void-workshop.git
cd void-workshop
./scripts/build.sh      # locked install, type checks, sidecar + frontend + release binary
./scripts/install.sh    # installs to ~/.local (no root): binary, sidecar, launcher, desktop entry
```

Then start **VOID Workshop** from your application menu, or run `void-workshop`.

On first launch, open **Settings → Sign-in & API key** and either click **Sign in with Claude** (uses your plan) or paste a Console API key → **Save key** (verified with the free Models API). Then **Settings → Model** → choose a model. Details: [guides/claude-plan.md](guides/claude-plan.md), [guides/api-key.md](guides/api-key.md).

Not using Claude? Open **Settings → Provider & model**, pick **ChatGPT** or **Grok** and paste your OpenAI or xAI API key, or pick **Ollama** for free local models. The provider you choose there is the default for new chats; each chat can be moved to another one from the model menu. See [guides/chatgpt-grok.md](guides/chatgpt-grok.md) and [guides/ollama.md](guides/ollama.md).

## Use

1. **Open project** (top bar). The agent can only access that folder (plus directories you explicitly add under *Settings → Project access*).
2. Pick a mode, a model (grouped by provider: Claude, ChatGPT, Grok, Ollama) and, for Claude, the account (plan or API key) under the prompt box, describe the task and press **Enter** (Shift+Enter for a new line). **New session** in the top bar starts a fresh conversation.
   - *Ask before edits*: every file write and command opens an approval dialog: *Apply change* / *Run once* / *Deny* (with an optional note to the agent).
   - *Edit automatically*: file changes apply without asking (still reviewable and revertible in **Changes**); commands still ask.
   - *Auto*: file changes and sandboxed commands run without asking. Blocked commands stay blocked, sensitive files still ask, and without the sandbox every command asks.
   - *Plan mode*: the agent only reads files and replies with a plan. Approve it with the mode to continue in, or reply to revise it.
3. You can switch mode, model, account, effort or fast mode in the middle of a session; the change applies from the next action.
   While the agent works, **Enter queues** your message; it is sent when the turn ends (all queued messages together, or one per turn: *Settings → Speed & tokens*). ⚡ on a queued message interrupts the current step and sends it now.
   The **context meter** (e.g. `48k / 200k`) shows how much is re-sent each step; click it while the agent is idle to compact the conversation.
4. Watch progress in the conversation; build and test output appears in the bottom panel.
5. Review in **Changes**: open each diff, **Accept** or **Reject** (restores the original). Optionally select files and **Commit**.
6. **Stop** cancels the running turn at any time; **Finish** ends the task's session. Sending a message to a finished task resumes its saved session.

The bottom terminal runs single commands you type or pick from the suggestions (detected from `package.json`, `Cargo.toml`, etc.). Each runs only after you confirm it, without a shell, with a timeout and output limit.

## VOID Portal: your phone as a remote

<table>
  <tr>
    <td><img src="docs/screenshots/portal-home.png" width="200" alt="VOID Portal home: PC online, tasks and a pending approval"></td>
    <td><img src="docs/screenshots/portal-approval.png" width="200" alt="Approving a file change from the phone"></td>
    <td><img src="docs/screenshots/portal-task.png" width="200" alt="A task's conversation on the phone"></td>
    <td><img src="docs/screenshots/portal-settings.png" width="200" alt="VOID Portal settings and themes"></td>
  </tr>
</table>

VOID Portal is the Android companion app. Start and queue tasks, approve changes and commands (straight from the notification if you like), switch provider, model, mode and account, and hear when a task finishes or needs you. The phone and the PC both connect *out* to a relay, and every frame is end-to-end encrypted (AES-256-GCM) with a secret that only the pairing QR code carries, so the relay never sees your code, prompts or keys.

**There is no shared relay: you deploy your own**, on a free Cloudflare account (the free tier is plenty for one person):

```bash
cd remote/relay
npm install
npx wrangler login       # authorise wrangler in the browser, once
npx wrangler deploy      # prints https://void-relay.<your-subdomain>.workers.dev
node test/smoke.mjs wss://void-relay.<your-subdomain>.workers.dev   # checks the deployed relay
```

Then in VOID Workshop open **Settings → VOID Portal (phone)**, enter `wss://void-relay.<your-subdomain>.workers.dev` as the relay, and click **Pair a phone**. Install the app and scan the code:

- **Download it:** the newest build is **VOID Portal 1.14.0** ([VOID-Portal-1.14.0.apk](https://github.com/M4S4T0-V01D/void-workshop/releases/download/portal-v1.14.0/VOID-Portal-1.14.0.apk)); every version is under [Releases](https://github.com/M4S4T0-V01D/void-workshop/releases). Android asks you to allow installs from your browser or file manager the first time.
- **Or build it** with JDK 17: `cd remote/android && ./gradlew :app:assembleRelease`.

Either way, the APK contains no relay, account or key: it learns your relay from the pairing code. The full guide, including the optional R2 bucket for app updates and what to do if a pairing code leaks, is in [remote/README.md](remote/README.md#your-own-relay).

## Your data stays yours

- **No telemetry, no accounts, no author servers.** The only network traffic is to the model provider each chat uses (Anthropic, OpenAI, xAI or a local Ollama) and, if you use VOID Portal, to the relay you deployed.
- **Keys** are kept in the desktop Secret Service (KWallet or GNOME Keyring) or an owner-only file, are never shown to the agent, and never leave the machine except in requests to the provider they belong to.
- **History** (tasks, approvals, costs) lives in a local SQLite database under `~/.local/share/void-workshop`; uninstall with `--purge` deletes it.
- **The agent** is treated as untrusted: it only sees the project folder, runs commands in a sandbox, and can't read `.env` files, SSH keys or other secrets without asking. See [guides/security.md](guides/security.md).

## Start, stop, update, uninstall

| | |
|---|---|
| Start | App menu → VOID Workshop, or `void-workshop` |
| Development mode | `./scripts/dev.sh` (hot-reloading UI) |
| Stop | Close the window. Running tasks are interrupted cleanly and their history is kept. |
| Update | `git pull && ./scripts/build.sh && ./scripts/install.sh` (VOID Portal: install the newer APK from [Releases](https://github.com/M4S4T0-V01D/void-workshop/releases) over the old one, or rebuild it) |
| Uninstall | `./scripts/uninstall.sh` (keeps data and key) or `./scripts/uninstall.sh --purge` (also deletes history, settings and the stored key) |

Local data lives in `~/.local/share/void-workshop` (SQLite history, logs, file originals, agent session transcripts) and `~/.config/void-workshop` (key file, only if you chose the file backend).

## Tests

```bash
npm test                    # every suite, one file at a time, niced and memory-capped
npm run lint && npm run typecheck && npm run format:check
VOID_LIVE_SDK=1 npm test    # also run zero-cost checks against the real Agent SDK runtime
```

## Architecture

```
┌──────────── Tauri window (React + TypeScript) ─────────────┐
│  no network, no filesystem, no key: invoke() only          │
└───────────────┬────────────────────────────────────────────┘
                │ allow-listed method + size-checked params
┌───────────────▼──────────── Rust shell ────────────────────┐
│  refuses root · spawns sidecar with a scrubbed environment │
└───────────────┬────────────────────────────────────────────┘
                │ JSON lines over stdio
┌───────────────▼──────────── Node sidecar ──────────────────┐
│  zod-validated RPC · path & command policy · approvals     │
│  budgets · SQLite (node:sqlite) · git (argv, hardened)     │
│  Claude Agent SDK ── key helper or Claude plan login ► API │
│        └─ loopback gateway (per-process token) ► OpenAI /  │
│           xAI Chat Completions, or local Ollama            │
└────────────────────────────────────────────────────────────┘
```

See [guides/security.md](guides/security.md) for the full security model and known limitations.

## Translations

Both apps use the English text as the translation key, so a missing translation shows English instead of breaking.

- **Desktop:** `src/i18n/locales/<code>.json`. Plurals are objects keyed by plural category (`one`, `few`, `many`, `other`…). `npm run i18n` lists missing and stale entries, and the web tests fail on placeholders that differ from English.
- **VOID Portal:** `remote/android/app/src/main/assets/i18n/<code>.json`, keyed by the strings the Kotlin code passes to `tr()` and `trn()`. `I18nTest` (`./gradlew :app:testDebugUnitTest`) checks that each language is complete, has no stale keys, keeps every `{placeholder}` and has the plural forms its language needs.

To add a language, add it to `LANGUAGES` in `src/i18n/index.ts` and in `I18n.kt`, add both catalogs and a `site/i18n/<code>.json` for the website, then run the checks above.

## Website

The [project site](https://m4s4t0-v01d.github.io/void-workshop/) is served by GitHub Pages from `docs/` in 13 languages. Pages are generated: edit `site/template.html` or a translation in `site/i18n/<lang>.json` (`en.json` is the source of truth), then run `node site/build.mjs`. The build refuses a translation with a missing key or markup that differs from English; `node site/build.mjs --check` fails if `docs/` is out of date.

## Author and license

Made by [M4S4T0-V01D](https://github.com/M4S4T0-V01D). MIT licensed, see [LICENSE](LICENSE). VOID Workshop is an independent project, not affiliated with or endorsed by Anthropic, OpenAI or xAI. Use of each provider's API is subject to that provider's terms.
