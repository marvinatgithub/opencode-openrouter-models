# Spec: OpenRouter Models Sidebar

| | |
|---|---|
| **Current version** | V2, released as `0.2.0` |
| **Status** | Implemented; verified on stock OpenCode 2.4.3 |
| **Baseline** | OpenCode V2 2.4.3, Node.js 24 or later |

This is the single, living specification for the plugin. Sections 1–10 always describe the current behavior. Section 11 records every change: why it was made, what was decided, and how it was verified.

**Changing the spec.** Add a new entry at the end of section 11 with `Status: proposed`, covering the objective, the behavior change, success criteria (including what must not change), and any boundary changes. Once it is approved, set `Status: approved` and implement it. After it ships, update sections 1–10 to match, set `Status: implemented`, and bump the version above. Never rewrite an earlier entry.

---

## 1. Objective

On stock OpenCode V2, show which upstream models OpenRouter reported for the primary and compaction calls in the current session. The goal is transparency about which model produced the output, including when a router such as Auto Code picks it.

Counts start when the plugin is enabled. They are not billing totals, token counts, or a count of messages still in history.

## 2. Sidebar

- A collapsible `Models` section appears only in the TUI sidebar (`sidebar.content`), styled like the built-in MCP section. Collapse state is remembered. `/models` and the prompt and transcript footers are unchanged.
- The section appears only while the selected provider is `openrouter`. Switching away hides it without taking up space or resetting counts. With no observations, it shows no model rows.
- There is one row per full model ID. The provider prefix is stripped for display only (`anthropic/claude-opus-5.5` → `claude-opus-5.5`, `openrouter/unknown` → `unknown`).
- Rows sort by descending count, then by display label, then by full ID.
- A green dot means a counted response for that model is still streaming; otherwise the dot is muted. The `unknown` row is never shown as active.
- A root session's sidebar sums its own counts and those of its subagent sessions. A subagent's sidebar shows only its own counts. Each session's snapshot is requested from that session's own location (directory).

## 3. Counting

Each eligible response counts **exactly once**: either under its first resolved model or as `unknown`, never both.

| Term | Rule |
|---|---|
| **Eligible response** | An OpenRouter HTTP response whose kind is `primary` or `compaction`. Compaction responses count in the session where the compaction runs and share rows with primary responses. `title` and `generate` calls (including `/btw`) are never counted. |
| **Resolved model** | A `model` value of the form `vendor/model`, at most 256 characters, whose vendor is not `openrouter` (compared case-insensitively). Every `openrouter/*` ID is a router alias. A requested model echoed back unchanged counts if it passes these checks. |

| Outcome | When | Counts |
|---|---|---|
| Resolved | The response reports a resolved model | Once, under that model, as soon as it is first reported, without waiting for step completion or storage. Later frames are ignored. |
| Unknown | A 2xx response ends normally without reporting a resolved model: only alias, malformed, or missing `model` fields; frames dropped for exceeding 256 KB; an empty body; or a content type other than SSE or JSON, which passes through unparsed | Once, under `openrouter/unknown`, when the response ends |
| Nothing | A non-2xx response, or a response that is stopped or fails before reporting a resolved model | Nothing |

- A retry is a separate response and counts on its own terms.
- Stop keeps a count already observed. Undo, Redo, and committing an undo do not change the tally. No assistant-step attribution is required.
- Observation never changes the provider stream: bytes, backpressure, and cancellation pass through unchanged, and errors in counting are isolated from the stream.

## 4. Persistence and sync

- Only aggregate counts are persisted, per session: model ID → count. No request or response content is stored.
- Opening or reconnecting restores recorded totals without mixing sessions or double-counting updates. Restored rows start inactive.
- Stored counts are loaded as recorded, without migration. Invalid stored entries are ignored.
- Snapshots carry a server epoch and a revision. A client keeps the newer revision within an epoch and accepts any snapshot from a new epoch, which happens after a server restart.

## 5. Interfaces and identifiers

These identifiers are stable. Changing any of them is a breaking change that must go through section 11.

| Item | Value |
|---|---|
| Server plugin ID (also the storage namespace) | `openrouter-models` |
| TUI plugin ID (also the namespace for the saved collapse setting) | `openrouter-models-tui` |
| RPC ID | `openrouter-models` |
| RPC method | `get`: input `{ sessionID }`, output a snapshot |
| RPC event | `updated`: payload is a snapshot |
| Snapshot | `{ sessionID, epoch, revision, models: [{ id, count, active }] }` (strings up to 256 characters, count ≥ 1) |
| Storage key and value | `sessions/<sessionID>` → `{ "<model ID>": <count> }` |
| Model ID format | `vendor/model`, matching `^[\w.-]+\/[\w.:-]+$`, at most 256 characters |
| Reserved row | `openrouter/unknown`, displayed as `unknown` |

## 6. Design decisions

| Decision | Rationale |
|---|---|
| Observe responses through the documented `http.response` session hook, filtered to the `openrouter` provider | It needs no proxy, fork, or request changes, and the response reports the routed model. |
| Treat every `openrouter/*` ID as an alias (prefix rule) | A hardcoded list of router names goes stale whenever OpenRouter adds a router. |
| Use the reserved ID `openrouter/unknown` for responses without a resolved model | It can't collide with a resolved model, passes the existing storage and RPC ID validation, and displays as `unknown` through the existing prefix stripping, so no schema changes are needed. |
| Count `unknown` only for 2xx responses that end normally | An interrupted or failed attempt counts only if it already produced an observation, and retries after provider failures don't add `unknown` rows. |
| Record `unknown` without an active state | It is only known once the response has ended. Marking it active and then inactive would flash a green dot. |
| Count compactions in the same rows as primary responses | They are model output that shapes the session. A separate badge would add UI complexity without a stated need. |
| Keep stored data as recorded | Storage, RPC shapes, and IDs are unchanged across versions, so no migration is needed. |

**Ownership in code.**
- `src/capture.ts` decides what a response reported: a resolved model, an unidentified end, or nothing.
- `src/index.ts` decides which responses are eligible and maps outcomes to ledger calls.
- `src/ledger.ts` owns counting, activity, and persistence.

## 7. Tech stack and structure

TypeScript, loaded directly by OpenCode V2 as a local server and TUI plugin through its documented plugin APIs. There is no build step.

The only runtime dependency is the OpenCode SDK, `@opencode/plugin`, pinned to `2.4.3`. An npm `overrides` entry forces `cross-spawn` to `7.1.2`, because the SDK pins the vulnerable 7.0.6 (see V2 in section 11). Remove the override once an SDK release requires a fixed version.

| Path | Role |
|---|---|
| `src/index.ts` | Server plugin: hooks OpenRouter responses, selects eligible kinds, registers RPC |
| `src/capture.ts` | Scans SSE and JSON response streams without altering them |
| `src/ledger.ts` | Session counts, activity, persistence, snapshot merging and aggregation |
| `src/rpc.ts` | RPC definition: `get` method and `updated` event schemas |
| `src/sidebar-sync.ts` | Per-location snapshot requests and root/subagent aggregation for the TUI |
| `src/tui.tsx` | Sidebar rendering and collapse state |
| `tests/` | Synthetic fixtures run with `node --test` |

## 8. Commands

From the plugin directory:

| Task | Command |
|---|---|
| Install dependencies | `npm ci` |
| Test | `npm test` (`bun test ./tests` is also compatible) |
| Type-check | `npm run typecheck` (`bun run typecheck` when Bun is available) |
| Check the package contents | `npm pack --dry-run` |
| Reload after installation | `opencode reload` |
| Isolated TUI check | `opencode --standalone` |

To read a session's counts (tested on 2.4.3), pass the session's directory in the header. Without it, the request goes to the default location and returns no rows:

```sh
opencode api post /api/rpc/openrouter-models/get \
  -H "x-opencode-directory:<session directory>" \
  --data '{"input":{"sessionID":"<session id>"}}'
```

## 9. Code style and testing

Use typed boundaries and descriptive camelCase names. Keep display labels separate from model identity:

```ts
const modelLabel = (modelID: string): string => modelID.slice(modelID.indexOf("/") + 1)
```

Write tests first. Use synthetic fixtures for:
- split SSE frames, duplicate frames, and JSON fallback;
- alias-only and missing metadata, oversized frames, empty bodies, and unsupported content types;
- non-2xx responses and retries;
- interruption and stream failure before and after observation;
- compaction versus title and generate calls;
- revert invariance, session isolation, and persistence and restore.

Before a release, smoke-test a real OpenRouter stream on stock OpenCode, including `/btw` and a manual compaction. Verify provider switching, collapse persistence, and layout against the MCP sidebar.

## 10. Boundaries

- **Always:**
  - leave the provider stream responsive;
  - use synthetic fixtures in tests;
  - persist only aggregate model counts and session bookkeeping;
  - count an eligible response at most once;
  - keep `openrouter/unknown` free of request or response content.
- **Ask first:**
  - before introducing a proxy, a new runtime dependency, or an unsupported workaround;
  - before counting `title` or `generate` calls;
  - before separating compaction counts from primary counts in the UI;
  - before splitting `unknown` into reasons.
- **Never:**
  - fork or patch OpenCode, or change provider requests for counting;
  - store credentials or raw prompts or responses;
  - present the tally as billing data;
  - guess a model for an `unknown` response, for example from the requested ID or a neighboring response.

**Out of scope (deferred):**

| Item | Reason |
|---|---|
| Other providers, desktop and web UI, transcript footers | The plugin targets OpenRouter in the TUI sidebar. |
| History backfill, cost and token analytics, counts reconciled to retained assistant steps | Not part of the transparency goal; counts are not billing data. |
| Separate compaction badge or row | Adds UI complexity; ask first if wanted. |
| Reasons for `unknown` (alias-only, oversized, no body) | Would need new UI and storage fields. |
| Error logging and failure indicators for storage, RPC, or loading problems | A separate visibility change. |
| Merging model variant suffixes (`:free`, `:nitro`) | Suffixed IDs stay separate rows. |
| Counting `title` or `generate` calls | Excluded by product decision. |

---

## 11. Change history

### V1 — Initial sidebar (`0.1.0`)

Status: implemented

- **Objective:** show which upstream models OpenRouter reported for primary calls, as a collapsible MCP-style sidebar section that only appears for the OpenRouter provider.
- **Rules:** counted only `primary` responses that reported a `vendor/model` ID not on a fixed alias list (`auto`, `auto-code`, `auto-beta`, `free`, `latest`) and not an echo of the requested alias. Responses without a usable model added nothing.
- **Verified:** unit fixtures and the type check. A live check on stock OpenCode 2.4.3 with Auto Code covered:
  - live counts and the green streaming dot;
  - Stop (Escape) keeping the count;
  - Undo and Redo invariance;
  - provider switching hiding and restoring the section;
  - `/models` and the footers left unchanged;
  - persistence across restart.

### V2 — Attribution rules (`0.2.0`)

Status: implemented

- **Objective:** count every eligible OpenRouter response, not only the ones that report a recognizable model, so users can see when the tally is incomplete. This is a minor bump: the plugin counts responses V1 ignored, but no stored data or interfaces change.
- **Changes:**
  1. Any model ID starting with `openrouter/` is an alias, replacing the fixed list.
  2. A successful response that never reports a usable model counts as `unknown` instead of disappearing.
  3. Compaction responses count alongside primary responses.
- **Resolved questions:**
  1. `unknown` sorts like any other row.
  2. Only 2xx responses that end normally can count as `unknown`; stopped, failed, and non-2xx attempts count nothing.
  3. Compaction and primary counts share rows with no visible distinction.
- **Success criteria:**
  - `openrouter/auto-code`, `openrouter/auto`, `openrouter/free`, `OpenRouter/whatever`, and `openrouter/some-new-router` are never counted as resolved. `x-ai/grok-4.7` still counts, including when it is the requested model.
  - An alias frame followed by `vendor/actual` counts once as `vendor/actual`, with no `unknown`.
  - Each of these adds `unknown: 1`:
    - an alias-only SSE stream;
    - a JSON body without `model`;
    - an oversized frame with no later model;
    - an empty 2xx body;
    - an unsupported content type.
  - HTTP 429 or 500, Stop before the first resolved model, and a stream error before it count nothing.
  - A primary and a compaction response from the same model produce one row with count 2. `title` and `generate` count nothing.
  - `unknown` is never shown as active.
  - Must not change:
    - provider stream bytes, backpressure, and cancellation;
    - Stop, Undo, and Redo invariance;
    - persistence and restore;
    - RPC and event shapes and all IDs;
    - provider gating, collapse state, and the root rollup with location routing.
- **Verified:**
  - 32 unit tests and the type check pass. Seven deliberately injected bugs were each caught by at least one test.
  - Live on stock OpenCode 2.4.3 with Auto Code:
    - one prompt added exactly one resolved row and no `unknown`;
    - `/btw` added nothing;
    - a manual compaction (`POST /api/session/<id>/compact`) added one count to the same row;
    - existing sessions' stored counts and the root rollup were unchanged.
  - Not re-checked live in V2: Stop, Undo and Redo, provider switching, and collapse state. Their code paths (`src/tui.tsx`, `src/sidebar-sync.ts`) are unchanged.
- **Dependencies (approved before release):**
  - The pre-release `npm audit` found a critical advisory, [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), in `cross-spawn` 7.0.6. The latest OpenCode SDK (2.4.3) pins that version exactly.
  - An npm `overrides` entry forces 7.1.2, which is in the same major version and contains the fix. This leaves no critical or high advisories, only three moderate `glob`/`minimatch` advisories with no compatible fix.
  - Tests, the type check, and a live `opencode reload` passed with the override.
