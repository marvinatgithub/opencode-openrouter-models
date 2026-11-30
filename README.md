# OpenRouter Models Sidebar

A local plugin for stock OpenCode V2 (baseline 2.4.3). The collapsible **Models** section in the session sidebar shows which upstream models OpenRouter reported, including when using Auto Code. Select an OpenRouter model to see the section; switching providers hides it without clearing counts. The `/models` picker and the prompt and transcript footers are unchanged.

Each row counts observed primary responses in the current session (including subagent sessions spawned by a root session), once per response as soon as it reports a concrete model. The dot is green while a counted response is streaming. Stop keeps an observation already made, and Undo, Redo, and committing an undo do not change the tally. Counts persist across restarts, start when the plugin is enabled, and are **not billing data**. Responses that never report a concrete model, along with auxiliary calls such as title generation, are not counted.

## Install

Tested with stock OpenCode **2.4.3** in the terminal. Connect your OpenRouter account in OpenCode before using the plugin.

### From GitHub

Install the tagged release:

```sh
opencode plugin add 'github:marvinatgithub/opencode-openrouter-models#v0.1.0'
```

This adds the plugin to your global OpenCode config. If you already installed a local copy, move it out of the plugin discovery directory first so OpenCode doesn't try to load both.

### From a local checkout

Clone or unpack the repository at `~/.config/opencode/plugins/opencode-openrouter-models` (or `${XDG_CONFIG_HOME}/opencode/plugins/opencode-openrouter-models` if set). OpenCode discovers the server and TUI parts together; no config entry is needed. To install the local checkout's dependencies, run `npm ci` in the plugin directory with Node.js 24 or later. If upgrading an older local checkout, rename it rather than installing a second copy. The internal plugin IDs are unchanged, so saved counts and the sidebar setting remain available.

### Verify or remove

Run `/reload` in the TUI (or `opencode reload` from your shell). Use `/models` to select an OpenRouter model, such as Auto Code. Send a prompt and look for **Models** in the session sidebar. The plugin does not backfill existing conversations.

To remove the GitHub install, run `opencode plugin remove 'github:marvinatgithub/opencode-openrouter-models#v0.1.0'` with the same specifier you installed. For a local checkout, move the entire package directory **outside** `plugins/` and remove any explicit config entry you added. Reload OpenCode after removal. Uninstalling leaves sessions and previously stored counts intact.

## Development

With Node.js 24+, run `npm ci`, `npm test`, and `npm run typecheck`. There is no separate build: OpenCode loads the TypeScript entrypoints directly. The server observes responses without changing request parameters, persists only aggregate session/model bookkeeping, and sends snapshots over RPC. The TUI contributes only to `sidebar.content`. See [SPEC.md](SPEC.md) for the full behavior and boundaries.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE)
