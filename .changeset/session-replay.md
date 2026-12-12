---
"@spoar/sdk": minor
"@spoar/client": minor
---

Add `@spoar/sdk/replay` with the `replay()` plugin, which records visits after consent with form values and page text masked, and let `createProxy` pass recordings on. It needs `@rrweb/record` and a project with session replay on. The read client gets `replays()`, `replay()`, `replayEvents()` and `deleteReplay()` on a project scope.
