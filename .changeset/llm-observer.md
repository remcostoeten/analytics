---
"@spoar/sdk": minor
"@spoar/client": minor
---

Add `@spoar/sdk/llm` with `observeLlm()`, AI SDK middleware that records the tokens, cost, duration and failures of your app's model calls without sending prompts, answers or the provider key. The read client gets `llm()` on a project scope, with the cost per day, model and feature.
