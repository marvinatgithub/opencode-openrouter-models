# OpenRouter Models Sidebar for OpenCode

See which upstream models OpenRouter actually used in your OpenCode session, even when a router such as **Auto Code** picks the model for you.

[![OpenCode 2.4.3](https://img.shields.io/badge/OpenCode-2.4.3-blue)](https://opencode.ai)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow)](LICENSE)

Example sidebar section:

```text
▼ Models
• claude-opus-5.5        12
• gemini-4-hydrogen       4
• unknown                 1
```

The plugin adds a collapsible **Models** section to the session sidebar of the OpenCode terminal UI. Each row is a model that OpenRouter reported, with the number of responses it produced in this session.

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [How responses are counted](#how-responses-are-counted)
- [Privacy](#privacy)
- [Uninstalling](#uninstalling)
- [Development](#development)
- [License](#license)

## Features

- **Resolved models, not routers.** It shows the concrete model behind Auto, Auto Code, Free, and any other OpenRouter router.
- **Live activity.** A green dot marks a model whose response is still streaming.
- **Visible gaps.** Successful responses that never name a model are counted as `unknown` instead of disappearing.
- **Subagent rollup.** A root session includes the counts of its subagents; a subagent's sidebar shows only its own.
- **Persistent.** Counts survive restarts and are kept per session.
- **Unobtrusive.** It appears only while an OpenRouter model is selected. `/models` and the prompt and transcript footers are unchanged.

## Requirements

| Requirement | Version |
|---|---|
| [OpenCode](https://opencode.ai), terminal UI | 2.4.3 (tested) |
| OpenRouter account connected in OpenCode | — |
| Node.js (local checkout only) | 24 or later |

## Installation

### From GitHub (recommended)

```sh
opencode plugin add 'github:marvinatgithub/opencode-openrouter-models#v0.2.0'
```

This adds the plugin to your global OpenCode config. If you already have a local copy installed, first move it out of the plugin discovery directory so OpenCode doesn't load both.

### From a local checkout

1. Clone or unpack the repository into `~/.config/opencode/plugins/opencode-openrouter-models`, or `${XDG_CONFIG_HOME}/opencode/plugins/opencode-openrouter-models` if `XDG_CONFIG_HOME` is set.
2. In that directory, install the dependencies:

   ```sh
   npm ci
   ```

OpenCode discovers the server and TUI parts together; no config entry is needed.

If you are upgrading an older local checkout, rename it rather than installing a second copy. The internal plugin IDs are unchanged, so saved counts and the sidebar setting carry over.

### Verify

1. Run `/reload` in the TUI, or `opencode reload` from your shell.
2. Use `/models` to select an OpenRouter model, such as Auto Code.
3. Send a prompt and look for **Models** in the session sidebar.

The plugin doesn't backfill existing conversations; counting starts once it is enabled.

## Usage

| Element | Meaning |
|---|---|
| `▼ Models` / `▶ Models` | Click the header to collapse or expand the section. The state is remembered. |
| Row label | The model ID without its vendor prefix, such as `claude-opus-5.5` for `anthropic/claude-opus-5.5` |
| Green dot | A response from this model is still streaming. `unknown` is only known once a response has ended, so its dot is never green. |
| Muted dot | No response from this model is streaming. |
| Count | Responses attributed to this model in the session, including subagents when viewing a root session |
| `unknown` | Successful responses that ended without naming a concrete model |

Rows are sorted by count, highest first, then alphabetically. Switching to another provider hides the section without resetting the counts.

## How responses are counted

Each eligible response is counted **once**: under its model as soon as it first reports one, or as `unknown` when it ends without one.

| Response | Result |
|---|---|
| Primary response or conversation compaction that reports a concrete model | Counted under that model |
| Successful response that ends without a concrete model | Counted as `unknown` |
| Failed, stopped, or rejected (non-2xx) response without a concrete model | Not counted |
| Title generation and `/btw` | Never counted |

- **Routers are not models.** Any model ID under `openrouter/`, such as `openrouter/auto-code`, is treated as a router and never gets its own row.
- **Stop, Undo, and Redo.** Stop keeps a count already made. Undo, Redo, and committing an undo don't change the tally.
- **Retries.** A retried request is a separate response and is counted on its own terms.

> [!NOTE]
> Counts show which models produced the output. They are **not billing data** and are not token or cost totals.

The full rules are in [SPEC.md](SPEC.md).

## Privacy

The plugin observes responses without changing requests or the response stream. It stores only aggregate counts per session (model ID and number). Prompts, responses, and credentials are never stored.

## Uninstalling

- **GitHub install:** run `opencode plugin remove` with the same specifier you installed, for example:

  ```sh
  opencode plugin remove 'github:marvinatgithub/opencode-openrouter-models#v0.2.0'
  ```

- **Local checkout:** move the entire package directory **outside** `plugins/`, and remove any explicit config entry you added.

Reload OpenCode afterwards. Uninstalling leaves your sessions and previously stored counts intact.

## Development

Requires Node.js 24 or later. There is no build step; OpenCode loads the TypeScript entry points directly.

| Task | Command |
|---|---|
| Install dependencies | `npm ci` |
| Run tests | `npm test` |
| Type-check | `npm run typecheck` |
| Check the package contents | `npm pack --dry-run` |

The server part observes OpenRouter responses and serves per-session snapshots over RPC. The TUI part contributes only to `sidebar.content`. Behavior, interfaces, design decisions, and the change history are in [SPEC.md](SPEC.md); release notes are in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
