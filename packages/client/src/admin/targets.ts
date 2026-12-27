import type {
  AlertDeliveryList,
  AlertsStatus,
  AlertTarget,
  AlertTargetList,
  DeliveriesQuery,
  ExternalAlertSent,
  RotatedSecret,
  SendExternalAlert,
  ResentDelivery,
  TargetChanges,
  TargetChangesResponse,
  TargetTest,
} from "@spoar/contract";
import type { Json } from "@spoar/shared/http";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { iso } from "../scope";
import type { ClientResult, DateInput, Send } from "../types";
import type { WebUrl } from "./annotations";

export type ExternalAlertInput = Omit<SendExternalAlert, "url" | "occurredAt"> & {
  url?: Nullable<WebUrl>;
  occurredAt?: DateInput;
};

import type {
  DiscordTarget,
  MailOptions,
  MailTarget,
  SlackOptions,
  SlackTarget,
  Target,
  UniqueNames,
  UrlOptions,
  WebhookTarget,
} from "./target-types";

export type AlertsAdmin<Projects extends ProjectID> = {
  sync: <const Targets extends readonly Target[]>(
    project: Projects,
    targets: UniqueNames<Targets>,
  ) => ClientResult<TargetChanges>;
  list: (project: Projects) => ClientResult<AlertTarget[]>;
  set: (project: Projects, target: Target) => ClientResult<TargetChanges>;
  remove: (project: Projects, name: string) => ClientResult<null>;
  test: (project: Projects, name: string) => ClientResult<TargetTest["data"]>;
  rotate: (project: Projects, name: string) => ClientResult<RotatedSecret["data"]>;
  deliveries: (project: Projects, query?: DeliveriesQuery) => ClientResult<AlertDeliveryList>;
  resend: (project: Projects, delivery: string) => ClientResult<ResentDelivery["data"]>;
  status: () => ClientResult<AlertsStatus["data"]>;
  send: (project: Projects, alert: ExternalAlertInput) => ClientResult<ExternalAlertSent["data"]>;
};

/**
 * @name mail
 * @description A mail target: the addresses that get this project's alerts. `name` defaults to
 * `mail`, `on` to every issue event and `enabled` to `true`.
 *
 * @example
 * mail({ to: ["remco@gmail.com"], on: ["issue.regression"] });
 */
export function mail<const Name extends string>(
  options: MailOptions & { name: Name },
): MailTarget<Name>;
export function mail(options: MailOptions & { name?: undefined }): MailTarget<"mail">;
export function mail(options: MailOptions & { name?: string }): MailTarget {
  return { ...options, channel: "mail" };
}

/**
 * @name webhook
 * @description A webhook target: an `https://` URL that gets each batch of alerts as a signed
 * `WebhookBody`. `name` defaults to `webhook`; the signing secret comes back from `sync` or
 * `rotate`.
 *
 * @example
 * webhook({ name: "ops", url: "https://ops.example.com/hooks/analytics" });
 */
export function webhook<const Name extends string>(
  options: UrlOptions & { name: Name },
): WebhookTarget<Name>;
export function webhook(options: UrlOptions & { name?: undefined }): WebhookTarget<"webhook">;
export function webhook(options: UrlOptions & { name?: string }): WebhookTarget {
  return { ...options, channel: "webhook" };
}

/**
 * @name discord
 * @description A Discord target: a Discord webhook URL that gets each batch of alerts as one
 * message. `name` defaults to `discord`.
 *
 * @example
 * discord({ url: "https://discord.com/api/webhooks/1/abc", on: ["issue.regression"] });
 */
export function discord<const Name extends string>(
  options: UrlOptions & { name: Name },
): DiscordTarget<Name>;
export function discord(options: UrlOptions & { name?: undefined }): DiscordTarget<"discord">;
export function discord(options: UrlOptions & { name?: string }): DiscordTarget {
  return { ...options, channel: "discord" };
}

/**
 * @name slack
 * @description A Slack target: a Slack incoming webhook URL that gets each batch of alerts as one
 * message. `name` defaults to `slack`.
 *
 * @example
 * slack({ url: "https://hooks.slack.com/services/T0/B0/abc" });
 */
export function slack<const Name extends string>(
  options: SlackOptions & { name: Name },
): SlackTarget<Name>;
export function slack(options: SlackOptions & { name?: undefined }): SlackTarget<"slack">;
export function slack(options: SlackOptions & { name?: string }): SlackTarget {
  return { ...options, channel: "slack" };
}

function targetBody(target: Target) {
  const body: { [key: string]: Json } = { channel: target.channel };
  if (target.name !== undefined) body.name = target.name;
  if (target.on !== undefined) body.on = target.on;
  if (target.enabled !== undefined) body.enabled = target.enabled;
  if (target.channel === "mail") body.to = target.to;
  else body.url = target.url;
  return body;
}

/**
 * @name alertsAdmin
 * @description The `admin.alerts` methods over the alert routes of one API: `sync` makes a
 * project's targets match a list, the others read or change one target by name.
 *
 * @example
 * const alerts = alertsAdmin<"skriuw">(send);
 * await alerts.sync("skriuw", [mail({ to: ["remco@gmail.com"] })]);
 */
function externalBody(alert: ExternalAlertInput) {
  const body: { [key: string]: Json } = {
    source: alert.source,
    kind: alert.kind,
    severity: alert.severity,
    title: alert.title,
    key: alert.key,
  };
  if (alert.detail !== undefined) body.detail = alert.detail;
  if (alert.url !== undefined) body.url = alert.url;
  if (alert.occurredAt !== undefined) body.occurredAt = iso(alert.occurredAt);
  return body;
}

export function alertsAdmin<Projects extends ProjectID>(send: Send): AlertsAdmin<Projects> {
  function targetsPath(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/alerts/targets`;
  }

  function targetPath(project: Projects, name: string) {
    return `${targetsPath(project)}/${encodeURIComponent(name)}`;
  }

  return {
    sync: (project, targets) =>
      send.data<TargetChangesResponse["data"]>({
        method: "PUT",
        path: targetsPath(project),
        body: { targets: targets.map((target) => targetBody(target)) },
      }),
    list: (project) =>
      send.data<AlertTargetList["data"]>({ method: "GET", path: targetsPath(project) }),
    set: (project, target) =>
      send.data<TargetChangesResponse["data"]>({
        method: "PUT",
        path: targetPath(project, target.name ?? target.channel),
        body: targetBody(target),
      }),
    remove: (project, name) => send.remove(targetPath(project, name)),
    test: (project, name) =>
      send.data<TargetTest["data"]>({ method: "POST", path: `${targetPath(project, name)}/test` }),
    rotate: (project, name) =>
      send.data<RotatedSecret["data"]>({
        method: "POST",
        path: `${targetPath(project, name)}/rotate`,
      }),
    resend: (project, delivery) =>
      send.data<ResentDelivery["data"]>({
        method: "POST",
        path: `/v2/projects/${encodeURIComponent(project)}/alerts/deliveries/${encodeURIComponent(delivery)}/resend`,
      }),
    deliveries: (project, query = {}) =>
      send.json<AlertDeliveryList>({
        method: "GET",
        path: `/v2/projects/${encodeURIComponent(project)}/alerts/deliveries`,
        query,
      }),
    status: () =>
      send.data<AlertsStatus["data"]>({ method: "GET", path: "/v2/admin/alerts/status" }),
    send: (project, alert) =>
      send.data<ExternalAlertSent["data"]>({
        method: "POST",
        path: `/v2/projects/${encodeURIComponent(project)}/alerts/external`,
        body: externalBody(alert),
      }),
  };
}
