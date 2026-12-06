---
"@spoar/cli": minor
---

Add `spoar check`: it reads the declared events, fetches the project's event catalog through `@spoar/client` and reports `undeclared-event`, `prop-type`, `prop-value`, `undeclared-prop`, `missing-prop` and `unseen-event` findings as text or with `--json`. It exits `1` when a finding is at or above `--fail-on` and `2` for a bad token, an unknown project or an unreachable API. `@spoar/client` is now a dependency.
