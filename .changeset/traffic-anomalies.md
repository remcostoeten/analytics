---
"@spoar/client": minor
---

Adds `scope.anomalies({ status })`, which lists a project's traffic anomalies in the scope's range, newest day first, and `admin.anomalies.dismiss(project, id)` and `admin.anomalies.restore(project, id)`. `system.runJob` accepts the new `anomalies` job.
