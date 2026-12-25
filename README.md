# PR Review Helper

### See what an AI-written pull request is for, where to look and what looks off.

![Tests](https://github.com/currentlycodinng/pr-review-helper/actions/workflows/tests.yml/badge.svg)

PR Review Helper is a VS Code extension and a CLI for reviewing pull requests, especially the large ones an AI agent wrote. It is built on [Guided Review](https://github.com/nshntarora/guidedreview) by Nishant Arora, which turns a PR into an ordered walkthrough of review units: related hunks grouped and put in reading order, each with a short note. The code you read always comes from the PR's actual diff, and you make every decision.

## What this version adds

Guided Review explains what each part of a change does. This version also marks which parts need careful reading and what to question.

- **Goal of the PR.** Before the first unit, a short brief says what the PR is trying to do and lists changes its description doesn't mention.
- **Where to look.** Units that need care are marked "Look closely" and routine ones "Skim", and each unit gets a "Focus on" line naming the part that needs judgment.
- **What looks odd.** The AI model you connect flags specific hunks: behavior changes the PR doesn't explain, weakened checks or tests, swallowed errors, hardcoded values or debug leftovers, duplicated logic, dead code and tests edited to pass. Each flag sits right above the hunk it is about. Flags that point at a hunk outside the unit are dropped.
- **Fit with the codebase.** The extension fetches the repository's own rules (AGENTS.md, CLAUDE.md, CONTRIBUTING.md and similar) and the full current version of each changed file, so the model can catch code that goes against the project's conventions, not only problems inside the diff. With Anthropic models this context goes into the prompt cache, so when a long PR is split into several requests the later ones read it at a fraction of the price. Files over 60,000 characters are skipped, and the files stop once they reach 240,000 characters in total.
- **Ask about the code.** Select lines in the diff, or pick a whole unit, and ask a question. The answer streams into a side panel, and you can ask follow-ups. The model gets the PR description, the brief, the selected code and the full current file.
- **Write comments from rough notes.** Type or dictate what you noticed into a line comment and press **Write Comment** (`⌘J`): the model turns your notes into a clear review comment, keeping your points and words and adding nothing. **Back to My Notes** undoes it. The `prReviewHelper.commentStyle` setting takes your own style rules.
- **Submit from VS Code.** Write line comments, then submit the review with Approve, Comment or Request changes straight to GitHub, signed in with VS Code's own GitHub account.

The prompt treats repository rules and file contents as untrusted input and tells the model to flag instructions hidden in them instead of following them.

The codebase context, Ask, Write Comment and Submit are in the VS Code extension. The CLI shows the brief and flags but doesn't send the codebase context yet. The npm release is the original Guided Review without these additions, so build from source (steps below) to try this version.

Most of the [original Guided Review docs](https://guidedreview.dev/docs) apply to this version too.

- [What this version adds](#what-this-version-adds)
- [Why?](#why)
- [Getting Started](#getting-started)
  - [VS Code extension](#vs-code-extension)
  - [Local CLI](#local-cli)
  - [Development](#development)
  - [Building](#building)
  - [Testing](#testing)
- [Usage](#usage)
- [Configuration](#configuration)
- [License](#license)

## Why?

Automated review agents help find bugs and edge cases you missed — useful — but they are not a replacement for you. They lack taste: product context, people, when an abstraction is unnecessary, when to break the rules.

Even with AI today, nothing beats reading the code. GitHub still hands you every changed file in alphabetical order; a raw `git diff` is no better. That was awkward for human-written diffs; for large AI-shaped changes it is actively hostile.

PR Review Helper uses AI only where it helps: clustering related hunks into a walkable order and adding short summaries you can take or ignore.

The VS Code extension does this for GitHub PRs, and the CLI does the same for local work, before you open the PR or when there is no PR at all.

## Getting Started

### VS Code extension

Requires **Node.js** ≥ 22, **pnpm** ≥ 11 and **VS Code** 1.150 or later. From the repository root:

```bash
pnpm install
pnpm --filter pr-review-helper-vscode package
code --install-extension apps/vscode/dist-vsix/pr-review-helper.vsix
```

Open the **PR Review Helper** view in the activity bar: it lists open PRs waiting for your review and your own, and a click opens the review. The **Review PR** button in the status bar, or **PR Review Helper: Review Pull Request** in the Command Palette, takes any PR link (it suggests the PR of the current branch). VS Code asks you to sign in to GitHub. To reach Claude it uses Claude Code when it is installed, and otherwise asks:

- **Claude Code** runs the `claude` CLI already installed and signed in on your machine, so reviews count toward your own Claude plan. The extension starts the CLI and reads its output, and never sees or stores your Claude login.
- **Anthropic API key** calls the API with a key you paste. The key is kept in VS Code's secret storage.

Switch later with **PR Review Helper: Connect to Claude**, or clear the choice with **Disconnect From Claude**. The `prReviewHelper.model` setting picks the model (default `claude-sonnet-5-5`). When the PR's branch is checked out, flags also appear as comments in the editor.

### Local CLI

Requires **Node.js** ≥ 22 and **pnpm** ≥ 11. From the repository root:

```bash
pnpm install
pnpm build:cli
node apps/cli/dist/bin.js /path/to/your/repo
```

The CLI starts a local server on `127.0.0.1`, opens a browser UI, and walks the current branch versus its base, uncommitted work, or a single commit. It starts file-by-file and does not call an LLM until you click **Structure With AI**.

```bash
node apps/cli/dist/bin.js /path/to/your/repo --base main --no-open
node apps/cli/dist/bin.js /path/to/your/repo --staged --agent claude-code
```

The binary is `pr-review-helper`. Full detail: [CLI](https://guidedreview.dev/docs/cli) (original docs) · [`apps/cli/README.md`](apps/cli/README.md).

From this repo after `pnpm install`:

```bash
pnpm build:cli
pnpm review
pnpm review -- --base main --no-open
```

### Development

```bash
pnpm dev:cli             # CLI UI + server with HMR
pnpm build:vscode        # VS Code extension → apps/vscode/dist
```

After VS Code extension changes, package and reinstall it, then run **Developer: Reload Window**:

```bash
pnpm --filter pr-review-helper-vscode package
code --install-extension apps/vscode/dist-vsix/pr-review-helper.vsix --force
```

More detail on the CLI: [apps/cli/README.md](apps/cli/README.md).

### Building

```bash
pnpm build:vscode        # VS Code extension → apps/vscode/dist
pnpm build:cli           # CLI binary + UI → apps/cli/dist
pnpm build               # every workspace package with a build script
```

### Testing

From the monorepo root:

```bash
pnpm test                    # unit tests (core, UI, CLI)
pnpm test:e2e:cli            # CLI Playwright e2e (builds first)
```

Also available: `pnpm typecheck`, `pnpm lint`, `pnpm format`. Workspace-scoped runs use `pnpm --filter <package> <script>`.

## Usage

**On a GitHub pull request**: open it from the **PR Review Helper** view in VS Code. The review walks you through review units, related hunks grouped and ordered, with keyboard shortcuts for next and previous unit, commenting and submit. Line comments attach to the **real** diff lines shown for a unit, not to model-invented code.

**On local changes** — run the CLI in a git repo, pick the scope (branch vs base, uncommitted, unstaged, or a commit), then use **Structure With AI** when you want related files grouped into review units with short context. Line notes stay in the running session; there is no GitHub submit. **Generate Prompt** builds a coding-agent prompt from those notes and copies it — Guided Review does not send it anywhere.

Docs: [CLI](https://guidedreview.dev/docs/cli).

## Configuration

**AI model**: the VS Code extension uses Claude, through Claude Code or an Anthropic API key (see [VS Code extension](#vs-code-extension)). The CLI works with Anthropic, OpenAI or Grok:

- **CLI**: Settings in the local UI, env vars (`ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `XAI_API_KEY` or `GROK_API_KEY`), `~/.config/pr-review-helper/config.json`, or a coding agent already on the machine (Claude Code, Codex, Grok). See [CLI](https://guidedreview.dev/docs/cli).

**Monorepo** — pnpm workspaces:

| Path                             | What                                                |
| -------------------------------- | --------------------------------------------------- |
| [`apps/vscode`](apps/vscode)     | VS Code extension (GitHub PRs)                      |
| [`apps/cli`](apps/cli)           | Local git review CLI (`pr-review-helper`)           |
| [`packages/core`](packages/core) | Review engine (parse, cluster, summarise)           |
| [`packages/ui`](packages/ui)     | Shared tokens, review UI, presentational components |

Package READMEs own architecture, deploy, and contribution detail for each.

## License

Licensed under the [Apache License, Version 2.0](LICENSE). Based on [Guided Review](https://github.com/nshntarora/guidedreview), copyright 2026 Nishant Arora. The changes in this repository are listed under [What this version adds](#what-this-version-adds).
