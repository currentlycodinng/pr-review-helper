# AGENTS.md

VS Code extension: GitHub PR diff → Claude → ordered **review units** in a webview panel. A CLI does the same for local git changes. pnpm workspaces, Node ≥ 22.

| Path            | What                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| `apps/vscode`   | VS Code extension: GitHub PRs in a webview panel                             |
| `apps/cli`      | Local git review — CLI server + browser UI                                   |
| `packages/core` | Review engine — parse, cluster, summarise, providers; no `chrome.*` or React |
| `packages/ui`   | Shared tokens/UI — source-only; no `chrome.*` or extension imports           |

## Import aliases

Prefer absolute imports over deep `../../` relatives:

| Alias                    | Resolves to         |
| ------------------------ | ------------------- |
| `@pr-review-helper/core` | `packages/core/src` |

Same-directory `./foo` is fine. Cross-folder imports should use the alias.

## Commands

`pnpm dev:cli` · `build` · `build:vscode` · `build:cli` · `typecheck` · `test` · `test:e2e` · `test:e2e:cli` · `lint` · `format`

After CLI edits: `pnpm --filter @pr-review-helper/cli test`, then `pnpm build:cli && pnpm review`. This repo does not publish the CLI to npm; run it from source.

After VS Code extension edits: `pnpm --filter pr-review-helper-vscode package`, `code --install-extension apps/vscode/dist-vsix/pr-review-helper.vsix --force`, then Developer: Reload Window. Tests live next to source (`*.test.*`); e2e under each app's `e2e/`.

## VS Code extension

The extension host (`apps/vscode/src`) loads the PR through VS Code's GitHub sign-in and runs Claude through Claude Code (`claude -p`) or an Anthropic API key. The webview (`src/webview`) renders the shared review UI with its own `ReviewHost` and talks to the extension host over `postMessage` RPC.

**Pipeline:** `parseDiff` → `buildPrompt` (chunk by file, never split a file) → `annotateReview` → review UI from the **real** diff. The engine lives in `@pr-review-helper/core`; the extension is a GitHub host on top of it.

**Invariant:** LLM plans structure + commentary only; never supplies code shown to the user.

Providers: `@pr-review-helper/core` (`ProviderClient`).

## Models and saved settings

- Adding models or changing defaults must preserve existing user configuration in both the VS Code extension and CLI. Apply defaults only when a setting is absent; never overwrite a saved model, provider, API key, endpoint, or other preference during loading, upgrading, or saving unrelated settings.
- A saved model remains the user's choice even if it was the previous default or is no longer in the model catalog. Preserve custom model IDs. If a model becomes unavailable, explain the failure and let the user choose a replacement; do not silently switch models or reset settings.
- When changing the model catalog, defaults, or configuration migrations, verify that existing saved settings survive loading and a settings save unchanged, while fresh configurations receive the new defaults. Prefer extending existing regression tests for these paths.

## packages/ui

- **ui:** source-only, apps transpile it with Vite. Tokens `@pr-review-helper/ui/theme.css`. Tailwind v4 that uses ui must `@source packages/ui/src/**/*.{ts,tsx}`.
- **review UI:** `@pr-review-helper/ui/review` contains the overlay, store, and host contract. The VS Code extension and the CLI supply their own hosts; shared review code must not import from an app. Import `review/styles/review.css` alongside the theme.

## Building UI

- There might already exist some components which we should use before we go ahead and use native elements or build our own. For example, always use the Button component instead of using the <button> element directly. If a relevant component exists but it needs significant rewrite to support the new change confirm the change with the user.
- Think about accessibility and make sure all components we create are accessible.

## Tailwind

- Tokens live in `@pr-review-helper/ui/theme.css`. Use semantic utilities (`bg-background`, `text-muted`, `text-warning`) — not raw hex or one-off arbitrary colors.
- Prefer utilities. Custom CSS only when Tailwind cannot own the markup (Shadow DOM reset, highlight.js, `.markdown-body`, MDX/legal prose, grain `::before`). Import the theme once; it already pulls in Tailwind.
- Text links use the document chrome (`a:not(.inline-flex)` → accent + bottom border on hover). Button-looking anchors use `buttonClassName`. No `cva` / `@apply`. Do not reconstruct `Button` when it already matches.

## Voice

Peer engineer, specific, dry.

- AI **structures** the review; humans decide. Never auto-approve / "reviews for you."
- BYO key; no product backend. Traffic: GitHub + user's provider only.
- Name **PR Review Helper**. Terms: review units, cluster, overlay, keyboard-first.
- Errors: what failed + what to try. No SaaS clichés or overclaiming model accuracy.

## Tests

Goal is **not** coverage. Goal is the fewest tests that still give confidence to ship. Every test is guilty until proven useful; if deleting it does not reduce shipping confidence, delete it. Prefer one meaningful integration test over ten tiny implementation tests.

**Unit:** test observable business logic, not rendering or React internals. Avoid mocks unless isolation is required.
**E2E:** executable journeys a user would care about. Do not E2E static marketing pages, "button exists," or exact wording.
**a11y:** interactive paths only (keyboard, focus trap, dialogs, forms) — not decorative markup.

**E2E selectors:** target product elements exclusively with `data-testid` / Playwright's
`getByTestId`. Do not locate elements by visible copy, accessible name, role, DOM structure,
CSS classes, `href`, or other mutable attributes. Add a small, semantic test ID to the product
markup when an E2E flow needs a stable hook; assertions on text or attributes of a test-ID
locator are fine.

Prefer consolidating overlapping tests and extracting shared setup over adding more cases. If a feature's complexity is mostly test surface, consider removing the feature instead.
