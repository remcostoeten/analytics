---
"@spoar/client": minor
"@spoar/sdk": minor
---

Add `eventCatalog` to the project scope for the new `GET /v2/projects/:project/events/catalog` route: every custom event of the period with its count, first and last seen, and the value types of its props. `builtin: true` adds the events the SDK sends on its own, and `read` or `admin` tokens also get up to five string samples per prop.
