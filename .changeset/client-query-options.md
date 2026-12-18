---
"@spoar/client": patch
---

Read option types such as `PathsOptions`, `HeatmapOptions` and `PropKeysOptions` now come from the API's own query schemas, so they cannot drift from what the API accepts; their shapes are unchanged.
