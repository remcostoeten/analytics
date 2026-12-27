---
"@spoar/sdk": patch
---

`flush()` on the server client now waits for events that are already being sent, instead of returning while they are still on the way.
