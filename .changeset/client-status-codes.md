---
"@spoar/client": patch
"@spoar/sdk": patch
---

In `@spoar/client` and `@spoar/sdk/admin`, an error answer without an error body now maps to the general code for its status: 403 reads as `FORBIDDEN` instead of `FORBIDDEN_ORIGIN`, and a 502 or 504 from a proxy in front of the API reads as `UNAVAILABLE` instead of `BAD_RESPONSE`.
