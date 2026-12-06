---
"@spoar/client": minor
---

Add `privacy()` to the project scope. It reads `GET /v2/projects/:project/privacy`, the public facts about how a project handles visitor data, and answers `NOT_FOUND` while the project's `privacyPage` switch is off. Project settings now include `privacyPage`.
