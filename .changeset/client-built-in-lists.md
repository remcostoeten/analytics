---
"@spoar/client": patch
---

`BuiltInMetric` and `BuiltInDimension` now come from the same lists the API checks, so the client types always match the metrics and dimensions the API accepts. The accepted names are unchanged.
