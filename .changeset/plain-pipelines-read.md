---
"@spoar/debugtools": minor
"@spoar/sdk": patch
---

The SQL console has a Pipeline mode: `events | where name == "signup" | summarize count() by path` compiles to SQL.
