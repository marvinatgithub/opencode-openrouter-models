# Changelog

## 0.2.0

- Adds an **unknown** row. A successful response that ends without naming a concrete model now counts once as `unknown` instead of disappearing, so you can see when the tally is incomplete. Failed, stopped, and non-2xx responses still count nothing, so retries don't inflate it. The `unknown` dot is never green.
- Counts conversation compactions alongside primary responses, in the same rows. Totals can rise compared with 0.1.0 for the same activity. Title generation and `/btw` are still excluded.
- Treats every `openrouter/` model ID as a router alias instead of matching a fixed list, so new OpenRouter routers are never shown as models. A concrete model whose name looks like an alias, such as `custom/free`, now counts even when it is also the requested model.
- Existing stored counts are kept as recorded. Storage, RPC shapes, and plugin IDs are unchanged.
- Overrides `cross-spawn` to 7.1.2 to fix the critical advisory [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) (command injection on Windows when spawning batch files). The pinned OpenCode 2.4.3 SDK, still the latest release, requires 7.0.6 exactly. The plugin itself never spawns processes.

### Known dependency advisories

`npm audit` reports no critical or high advisories. Three moderate advisories remain in the OpenCode 2.4.3 SDK's dependencies, with no compatible fix: the two `glob` and `minimatch` advisories listed under 0.1.0, plus [`glob` GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) (`ignore` patterns lack the brace-expansion limit). The sidebar code does not directly invoke either library or pass provider response data to glob matching.

## 0.1.0

- Adds a collapsible **Models** sidebar for OpenRouter in the OpenCode 2.4.3 TUI. It shows resolved model names, observed primary response counts, and streaming activity.
- Persists counts per session. The root sidebar includes subagent counts; child sidebars show only their own. Stop, Undo, and Redo don't erase observations.
- Excludes auxiliary requests, including `/btw`. Counts start after installation and are not billing data.

### Known dependency advisories

The OpenCode 2.4.3 SDK dependency brings in affected versions of [`glob`](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) and [`minimatch`](https://github.com/advisories/GHSA-g3hv-75wg-m249). Both advisories are moderate, and `npm audit` reports no compatible automatic fix. This release keeps the SDK pinned to the tested OpenCode version. The sidebar code does not directly invoke either library or pass provider response data to glob matching.
