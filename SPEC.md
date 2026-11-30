# Spec: OpenRouter Models Sidebar — V1

Status: complete — verified on stock OpenCode V2 (2.4.3)

## Objective

On stock OpenCode V2 (baseline 2.4.3), show which upstream models OpenRouter reported for primary calls in the current session. Counts start when the plugin is enabled. They are not billing totals, token counts, or a count of messages still in history.

## Acceptance criteria

- Add a collapsible `Models` section only to the TUI sidebar, styled like the built-in MCP section. Remember collapse state. Leave `/models` and the prompt and transcript footers unchanged.
- Show the section only when the selected provider is `openrouter`. Switching away hides it without taking up space or resetting counts. With no observations, show no model rows.
- Show one row per full resolved model ID, stripping the provider prefix for display only. Sort by descending count, then alphabetically. Show a green dot while an observed response for that model is streaming and a muted dot otherwise.
- Increment once per primary HTTP response as soon as it first reports a usable resolved model, without waiting for step completion or storage. Ignore duplicate frames, unresolved aliases, and title, compaction, and transient generation calls. A retry that returns its own usable model is a separate observation.
- Stop retains a count already observed; if the interrupted call never reports a usable model, there is nothing to count. Undo, Redo, and committing an undo do not change the tally. No assistant-step attribution is required.
- Persist only model and session bookkeeping. Opening or reconnecting restores recorded totals without mixing sessions or double-counting updates. Restored rows start inactive.

## Tech stack and structure

TypeScript local server and TUI plugin via OpenCode V2's documented APIs. `src/index.ts` hooks OpenRouter responses and registers RPC; `src/capture.ts` scans SSE/JSON streams; `src/ledger.ts` owns session counts, activity, and persistence; `src/rpc.ts` defines snapshots and updates; `src/tui.tsx` renders the sidebar; `tests/` holds synthetic fixtures.

## Commands

From the plugin directory:

- Test: `npm test` (`bun test ./tests` also compatible)
- Type-check: `npm run typecheck` (`bun run typecheck` when Bun is available)
- Reload after installation: `opencode reload`
- Isolated TUI check: `opencode --standalone`

## Code style

Use typed boundaries and descriptive camelCase names. Keep display labels separate from model identity:

```ts
const modelLabel = (modelID: string): string => modelID.slice(modelID.indexOf("/") + 1)
```

## Testing strategy

Use synthetic fixtures for split SSE frames, duplicate frames, JSON fallback, missing metadata, retries, interruption before and after observation, revert invariance, and session isolation. Smoke-test a real OpenRouter stream on stock OpenCode; verify provider switching, collapse persistence, and layout against the MCP sidebar.

## Boundaries

- Always: leave the provider stream responsive; use synthetic fixtures in tests; persist only aggregate model counts and session bookkeeping.
- Ask first: before introducing a proxy, new runtime dependencies, or an unsupported workaround.
- Never: fork or patch OpenCode, change provider requests for counting, store credentials or raw prompts/responses, or present the tally as billing data.

## Out of scope

Other providers, desktop/web UI, transcript footers, history backfill, cost/token analytics, and counts reconciled to retained assistant steps.
