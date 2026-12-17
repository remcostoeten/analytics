---
"@spoar/sdk": patch
---

The browser and server `track` signatures now share one `EventArgs` type, so both decide in the same way which props an event takes. Accepted arguments are unchanged. The types used in public signatures are now exported: `EventArgs`, `Envelope`, `Handlers`, `Hooks`, `Listener` and `SendResult` from `@spoar/sdk`, `ServerArgs`, `Handler` and `VisitorDetails` from `@spoar/sdk/server`, and `AdminStickinessOptions`, `Dimension`, `Metric`, `ExternalAlertInput`, `MailOptions` and `UrlOptions` from `@spoar/sdk/admin`.
