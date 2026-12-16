import type { ExternalAlert, SendExternalAlert } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { AlertStore } from "../ports/alerts";
import { dispatchAlerts } from "./dispatch";
import type { DispatchSummary } from "./dispatch";
import type { AlertsPlugin } from "./plugin";

export type ExternalAlertRun = DispatchSummary & { queued: number };

/**
 * @name externalAlert
 * @description The `external` alert event for an outside tool's report on a project, with
 * `detail` and `url` null when left out and `occurredAt` defaulting to now.
 *
 * @example
 * externalAlert("skriuw.com", { source: "shiplog", kind: "host.down", severity: "critical", title: "Down", key: "k" }, now);
 */
export function externalAlert(
  project: ProjectID,
  input: SendExternalAlert,
  now: Date,
): ExternalAlert {
  return {
    name: "external",
    project,
    alert: {
      source: input.source,
      kind: input.kind,
      severity: input.severity,
      title: input.title,
      detail: input.detail ?? null,
      url: input.url ?? null,
      key: input.key,
      occurredAt: input.occurredAt ? new Date(input.occurredAt).toISOString() : now.toISOString(),
    },
  };
}

/**
 * @name sendExternalAlert
 * @description Queues an outside tool's report for every enabled target of the project that
 * subscribes to `external`, with `<source>:<key>` as the delivery subject so a repeated report
 * never queues twice, then dispatches the due deliveries straight away instead of waiting for
 * the hourly alerts job. A failed send stays pending, and that job retries it under the retry
 * policy.
 *
 * @example
 * await sendExternalAlert(plugin, store, "skriuw.com", input, now); // ok({ queued: 1, sent: 1, retrying: 0, failed: 0 })
 */
export async function sendExternalAlert(
  plugin: AlertsPlugin,
  store: AlertStore,
  project: ProjectID,
  input: SendExternalAlert,
  now: Date,
): Promise<Result<ExternalAlertRun, EngineError>> {
  const channels = plugin.channels.map((channel) => channel.name);
  const event = externalAlert(project, input, now);
  const queued = await store.queue(
    [{ event, subject: `${input.source}:${input.key}` }],
    channels,
    now,
  );
  if (!queued.ok) return queued;
  if (queued.value.queued === 0) return ok({ queued: 0, sent: 0, retrying: 0, failed: 0 });
  const sent = await dispatchAlerts(store, plugin, now);
  if (!sent.ok) return sent;
  return ok({ queued: queued.value.queued, ...sent.value });
}
