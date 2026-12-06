---
"@spoar/client": minor
"@spoar/sdk": minor
---

`releases.mark(project, { release, date, url, note })` calls the new deploy hook, which marks a release with an automatic annotation before its first event arrives. Annotations carry a read-only `source`, `manual` or `auto`.
