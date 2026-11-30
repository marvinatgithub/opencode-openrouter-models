# Changelog

## 0.1.0

- Adds a collapsible **Models** sidebar for OpenRouter in the OpenCode 2.4.3 TUI. It shows resolved model names, observed primary response counts, and streaming activity.
- Persists counts per session. The root sidebar includes subagent counts; child sidebars show only their own. Stop, Undo, and Redo don't erase observations.
- Excludes auxiliary requests, including `/btw`. Counts start after installation and are not billing data.

### Known dependency advisories

The OpenCode 2.4.3 SDK dependency brings in affected versions of [`glob`](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) and [`minimatch`](https://github.com/advisories/GHSA-g3hv-75wg-m249). Both advisories are moderate, and `npm audit` reports no compatible automatic fix. This release keeps the SDK pinned to the tested OpenCode version. The sidebar code does not directly invoke either library or pass provider response data to glob matching.
