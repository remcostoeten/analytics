import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { AnomalyDirection, AnomalyExplanation, AnomalyMetric } from "./anomalies";
import { IssueLevel, VitalMetric, VitalRating } from "./enums";
import { Count, dataOf, Day, listOf, nullable, oneOf, Timestamp } from "./schema";

export const IssueAlertName = oneOf(["issue.new", "issue.regression"]);
export type IssueAlertName = Static<typeof IssueAlertName>;

export const AlertEventName = oneOf(
  [
    "issue.new",
    "issue.regression",
    "speed.drop",
    "release.regression",
    "traffic.anomaly",
    "external",
    "action.triggered",
    "report.daily",
    "report.weekly",
  ],
  {
    description:
      "`issue.new` for a new issue, `issue.regression` when a resolved issue happens again, `speed.drop` when yesterday's Real Experience Score fell against the week before, `release.regression` when a release is worse than the release before it, `traffic.anomaly` when the daily rollup finds a day of traffic far above or below the usual, `external` when a tool outside Spoar, such as a deploy monitor, reports something through `POST /v2/projects/:project/alerts/external`, `action.triggered` when an action with a trigger matches as that trigger says, `report.daily` yesterday's numbers each morning, `report.weekly` last week's on Mondays.",
  },
);
export type AlertEventName = Static<typeof AlertEventName>;

export const MailTransportName = oneOf(["smtp", "resend"]);
export type MailTransportName = Static<typeof MailTransportName>;

export const ChannelName = oneOf(["mail", "webhook", "discord", "slack"], {
  description: "How alerts are sent. Only the channels enabled in the deployment config work.",
});
export type ChannelName = Static<typeof ChannelName>;

export const TargetName = Type.String({
  minLength: 1,
  maxLength: 40,
  pattern: "^[a-z0-9][a-z0-9-]*$",
  description:
    "The target's name within the project, used in its paths; defaults to the channel name.",
});
export type TargetName = Static<typeof TargetName>;

export const EmailAddress = Type.String({ format: "email", maxLength: 254 });
export type EmailAddress = Static<typeof EmailAddress>;

export const HttpsUrl = Type.String({ format: "uri", pattern: "^https://", maxLength: 2048 });
export type HttpsUrl = Static<typeof HttpsUrl>;

export const TargetState = oneOf(["active", "paused", "failing"], {
  description:
    "`paused` when the target is disabled or its channel is off or not ready, `failing` when its last delivery failed, otherwise `active`.",
});
export type TargetState = Static<typeof TargetState>;

export const deliveryStatuses = ["pending", "sent", "failed"] as const;

export const DeliveryStatus = oneOf(deliveryStatuses, {
  description:
    "`pending` until sent, including between retries; `failed` once the retry policy runs out.",
});
export type DeliveryStatus = Static<typeof DeliveryStatus>;

const Subscription = Type.Array(AlertEventName, {
  minItems: 1,
  uniqueItems: true,
  description: "The alert events the target receives; both issue events by default.",
});
const Recipients = Type.Array(EmailAddress, {
  minItems: 1,
  maxItems: 20,
  uniqueItems: true,
  description: "Mail recipients.",
});
const WebhookUrl = Type.String({
  format: "uri",
  pattern: "^https://",
  maxLength: 2048,
  description: "The `https://` URL that receives a signed `WebhookBody` per batch.",
});
const DiscordUrl = Type.String({
  format: "uri",
  pattern: "^https://",
  maxLength: 2048,
  description: "The Discord channel's webhook URL.",
});

const SlackUrl = Type.String({
  format: "uri",
  pattern: "^https://hooks\\.slack\\.com/",
  maxLength: 2048,
  description: "The Slack channel's incoming webhook URL.",
});

const Time = Type.String({
  pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
  description: "A UTC time of day as `HH:MM`.",
});

export const QuietHours = Type.Object(
  { from: Time, to: Time },
  {
    description:
      "No alerts are sent from `from` until `to`, in UTC; a window may run past midnight. What is due then waits and is sent after it.",
  },
);
export type QuietHours = Static<typeof QuietHours>;

const TargetOptions = {
  quiet: Type.Optional(nullable(QuietHours)),
  name: Type.Optional(TargetName),
  on: Type.Optional(Subscription),
  enabled: Type.Optional(
    Type.Boolean({ description: "Set to false to pause it; true by default." }),
  ),
};

export const MailTargetInput = Type.Object({
  channel: Type.Literal("mail"),
  ...TargetOptions,
  to: Recipients,
});
export type MailTargetInput = Static<typeof MailTargetInput>;

export const WebhookTargetInput = Type.Object({
  channel: Type.Literal("webhook"),
  ...TargetOptions,
  url: WebhookUrl,
});
export type WebhookTargetInput = Static<typeof WebhookTargetInput>;

export const DiscordTargetInput = Type.Object({
  channel: Type.Literal("discord"),
  ...TargetOptions,
  url: DiscordUrl,
});
export type DiscordTargetInput = Static<typeof DiscordTargetInput>;

export const SlackTargetInput = Type.Object({
  channel: Type.Literal("slack"),
  ...TargetOptions,
  url: SlackUrl,
});
export type SlackTargetInput = Static<typeof SlackTargetInput>;

export const TargetInput = Type.Union([
  MailTargetInput,
  WebhookTargetInput,
  DiscordTargetInput,
  SlackTargetInput,
]);
export type TargetInput = Static<typeof TargetInput>;

export const SyncTargets = Type.Object({
  targets: Type.Array(TargetInput, {
    maxItems: 50,
    description:
      "The full list: missing targets are added, changed ones updated, and unlisted ones removed.",
  }),
});
export type SyncTargets = Static<typeof SyncTargets>;

const TargetFields = {
  id: Type.String({ minLength: 1 }),
  project: Type.String({ minLength: 1, description: "The project id." }),
  name: TargetName,
  on: Subscription,
  enabled: Type.Boolean(),
  quiet: nullable(QuietHours),
  state: TargetState,
  stateReason: nullable(Type.String({ description: "Why the target is paused or failing." })),
  createdAt: Timestamp,
  updatedAt: Timestamp,
};

export const AlertTarget = Type.Union([
  Type.Object({ channel: Type.Literal("mail"), ...TargetFields, to: Recipients }),
  Type.Object({ channel: Type.Literal("webhook"), ...TargetFields, url: WebhookUrl }),
  Type.Object({ channel: Type.Literal("discord"), ...TargetFields, url: DiscordUrl }),
  Type.Object({ channel: Type.Literal("slack"), ...TargetFields, url: SlackUrl }),
]);
export type AlertTarget = Static<typeof AlertTarget>;

export const AlertTargetList = listOf(AlertTarget);
export type AlertTargetList = Static<typeof AlertTargetList>;

export const TargetChanges = Type.Object({
  created: Type.Array(TargetName),
  updated: Type.Array(TargetName),
  removed: Type.Array(TargetName),
  secrets: Type.Record(Type.String(), Type.String({ minLength: 1 }), {
    description:
      "The `whsec_` signing secret of each new webhook target, by name. Shown only here.",
  }),
});
export type TargetChanges = Static<typeof TargetChanges>;

export const TargetChangesResponse = dataOf(TargetChanges);
export type TargetChangesResponse = Static<typeof TargetChangesResponse>;

export const RotatedSecret = dataOf(
  Type.Object({
    name: TargetName,
    secret: Type.String({
      minLength: 1,
      description: "The new `whsec_` signing secret, shown only here. The old one stops working.",
    }),
  }),
);
export type RotatedSecret = Static<typeof RotatedSecret>;

export const TargetTest = dataOf(
  Type.Object({
    name: TargetName,
    channel: ChannelName,
    delivered: Type.Boolean({ description: "Whether the provider accepted the sample alert." }),
    message: Type.String({ description: "What the provider answered, such as an SMTP error." }),
  }),
);
export type TargetTest = Static<typeof TargetTest>;

export const IssueAlert = Type.Object({
  name: IssueAlertName,
  project: Type.String(),
  issue: Type.Object({
    id: Type.String(),
    title: Type.String(),
    culprit: nullable(Type.String()),
    level: IssueLevel,
    count: Count,
    firstSeen: Timestamp,
    lastSeen: Timestamp,
    lastRelease: nullable(Type.String()),
    url: Type.String({ format: "uri", description: "The issue's API route." }),
  }),
});
export type IssueAlert = Static<typeof IssueAlert>;

export const SpeedAlert = Type.Object({
  name: Type.Literal("speed.drop"),
  project: Type.String(),
  speed: Type.Object({
    score: Type.Integer({
      minimum: 0,
      maximum: 100,
      description: "Yesterday's Real Experience Score: production, all devices, p75, UTC day.",
    }),
    previous: Type.Integer({
      minimum: 0,
      maximum: 100,
      description: "The score over the baseline days before it, 7 by default.",
    }),
    rating: VitalRating,
    worst: nullable(
      Type.Union(VitalMetric.anyOf, {
        description: "The metric whose score fell the most; null when none fell.",
      }),
    ),
    samples: Type.Integer({
      minimum: 0,
      description: "Samples of the most measured metric yesterday.",
    }),
    from: Timestamp,
    to: Timestamp,
    url: Type.String({ format: "uri", description: "The project's speed route." }),
  }),
});
export type SpeedAlert = Static<typeof SpeedAlert>;

export const ReleaseRegressionReason = oneOf(["score", "errors", "issues"], {
  description:
    "`score` when the Real Experience Score fell, `errors` when the error rate grew, `issues` when new issues appeared.",
});
export type ReleaseRegressionReason = Static<typeof ReleaseRegressionReason>;

export const ReleaseAlert = Type.Object({
  name: Type.Literal("release.regression"),
  project: Type.String(),
  release: Type.Object({
    name: Type.String({ description: "The release that regressed." }),
    previous: Type.String({
      description: "The release it is compared with: the one first seen just before it.",
    }),
    firstSeen: Timestamp,
    reasons: Type.Array(
      Type.Object({
        reason: ReleaseRegressionReason,
        before: Type.Number({
          description:
            "The previous release's value: its score, its errors per 1,000 pageviews or its new issues.",
        }),
        after: Type.Number({ description: "The same value for this release." }),
      }),
      { minItems: 1, description: "Every check that fired, in the order score, errors, issues." },
    ),
    url: Type.String({
      format: "uri",
      description: "The comparison of the two releases.",
    }),
  }),
});
export type ReleaseAlert = Static<typeof ReleaseAlert>;

export const AnomalyAlert = Type.Object({
  name: Type.Literal("traffic.anomaly"),
  project: Type.String(),
  anomaly: Type.Object({
    id: Type.String({ minLength: 1, description: "The anomaly id (`anm_...`)." }),
    day: Day,
    metric: AnomalyMetric,
    direction: AnomalyDirection,
    observed: Type.Number({ minimum: 0, description: "The count on the day." }),
    expected: Type.Number({ minimum: 0, description: "The median of the baseline days." }),
    explanation: AnomalyExplanation,
    botShareBefore: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "The baseline median of the share of all visitors the human filter removes.",
    }),
    botShareAfter: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "The share of all visitors the human filter removes on the day.",
    }),
    url: Type.String({ format: "uri", description: "The project's anomalies on that day." }),
  }),
});
export type AnomalyAlert = Static<typeof AnomalyAlert>;

export const ActionAlert = Type.Object({
  name: Type.Literal("action.triggered"),
  project: Type.String(),
  action: Type.Object({
    id: Type.String({ minLength: 1, description: "The action id (`act_...`)." }),
    name: Type.String(),
    mode: oneOf(["daily", "hourly", "each"]),
    event: Type.Optional(
      Type.Object(
        { name: Type.String(), path: Type.String(), at: Timestamp },
        { description: "The matching event, for `each`." },
      ),
    ),
    matches: Count,
    from: Timestamp,
    to: Timestamp,
    url: Type.String({ format: "uri", description: "The matching events." }),
  }),
});
export type ActionAlert = Static<typeof ActionAlert>;

const TopRow = Type.Object({ value: Type.String(), visitors: Count });

export const ReportAlert = Type.Object({
  name: oneOf(["report.daily", "report.weekly"]),
  project: Type.String(),
  report: Type.Object({
    from: Timestamp,
    to: Timestamp,
    visitors: Count,
    pageviews: Count,
    sessions: Count,
    bounceRate: Type.Number({ minimum: 0, maximum: 1 }),
    previousVisitors: Count,
    previousPageviews: Count,
    pages: Type.Array(TopRow, { description: "The top pages by visitors, up to 5." }),
    referrers: Type.Array(TopRow, { description: "The top referrers by visitors, up to 5." }),
    url: Type.String({ format: "uri", description: "The period's stats." }),
  }),
});
export type ReportAlert = Static<typeof ReportAlert>;

export const ExternalSeverity = oneOf(["info", "warning", "critical"], {
  description: "How serious the reporting tool says the event is.",
});
export type ExternalSeverity = Static<typeof ExternalSeverity>;

const ExternalSlug = Type.String({ minLength: 1, maxLength: 40, pattern: "^[a-z0-9][a-z0-9.-]*$" });
const ExternalTitle = Type.String({ minLength: 1, maxLength: 200, pattern: "\\S" });
const ExternalDetail = Type.String({ maxLength: 1000 });
const ExternalUrl = Type.String({ format: "uri", pattern: "^https?://", maxLength: 2048 });
const ExternalKey = Type.String({
  minLength: 1,
  maxLength: 200,
  description:
    "Identifies the occurrence. A target is sent one alert per `source` and `key`, ever, so put an incident or time window in it to alert again later.",
});

export const ExternalAlert = Type.Object({
  name: Type.Literal("external"),
  project: Type.String(),
  alert: Type.Object({
    source: ExternalSlug,
    kind: ExternalSlug,
    severity: ExternalSeverity,
    title: ExternalTitle,
    detail: nullable(ExternalDetail),
    url: nullable(ExternalUrl),
    key: ExternalKey,
    occurredAt: Timestamp,
  }),
});
export type ExternalAlert = Static<typeof ExternalAlert>;

export const SendExternalAlert = Type.Object(
  {
    source: Type.String({
      ...ExternalSlug,
      description: "The tool that reports it, such as `shiplog`.",
    }),
    kind: Type.String({ ...ExternalSlug, description: "What happened, such as `host.down`." }),
    severity: ExternalSeverity,
    title: ExternalTitle,
    detail: Type.Optional(nullable(ExternalDetail)),
    url: Type.Optional(nullable(ExternalUrl)),
    key: ExternalKey,
    occurredAt: Type.Optional(Timestamp),
  },
  {
    description:
      "An event from outside Spoar, sent to the project's targets that subscribe to `external`. `occurredAt` defaults to now.",
  },
);
export type SendExternalAlert = Static<typeof SendExternalAlert>;

export const ExternalAlertSent = dataOf(
  Type.Object(
    {
      queued: Count,
      sent: Count,
      retrying: Count,
      failed: Count,
    },
    {
      description:
        "`queued` counts the deliveries this call created, one per subscribed target, and is 0 for a repeated `source` and `key`. `sent`, `retrying` and `failed` count every due delivery the immediate dispatch handled.",
    },
  ),
);
export type ExternalAlertSent = Static<typeof ExternalAlertSent>;

export const AlertEvent = Type.Union([
  IssueAlert,
  SpeedAlert,
  ReleaseAlert,
  AnomalyAlert,
  ExternalAlert,
  ActionAlert,
  ReportAlert,
]);
export type AlertEvent = Static<typeof AlertEvent>;

export const WebhookBody = Type.Object(
  {
    v: Type.Literal(1, { description: "The body format version." }),
    sentAt: Timestamp,
    events: Type.Array(AlertEvent, { description: "The batch's alert events, newest first." }),
  },
  { description: "What a webhook target receives, signed with its `whsec_` secret." },
);
export type WebhookBody = Static<typeof WebhookBody>;

export const AlertDelivery = Type.Object({
  id: Type.String({ minLength: 1 }),
  target: Type.String({
    minLength: 1,
    maxLength: 40,
    description: "The name of the target it was sent to.",
  }),
  channel: ChannelName,
  event: AlertEventName,
  subject: Type.String({
    description:
      "What the alert is about: the issue id, `<issue>@<regressedAt>` for a regression, `<project>@<day>` for a speed drop, or `<project>@<release>` for a release regression, the anomaly id for a traffic anomaly, or `<action>@<day or hour>` for an action.",
  }),
  status: DeliveryStatus,
  attempts: Type.Integer({ minimum: 0, description: "Tries so far." }),
  nextAttemptAt: nullable(
    Type.String({ ...Timestamp, description: "When a pending delivery is tried next." }),
  ),
  lastError: nullable(Type.String({ description: "The error of the last failed try." })),
  sentAt: nullable(Timestamp),
  createdAt: Timestamp,
  payload: Type.Union(
    [IssueAlert, SpeedAlert, ReleaseAlert, AnomalyAlert, ExternalAlert, ActionAlert, ReportAlert],
    { description: "The alert event as sent." },
  ),
});
export type AlertDelivery = Static<typeof AlertDelivery>;

export const DeliveriesQuery = Type.Object({
  status: Type.Optional(DeliveryStatus),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  cursor: Type.Optional(Type.String({ minLength: 1 })),
});
export type DeliveriesQuery = Static<typeof DeliveriesQuery>;

export const ResentDelivery = dataOf(
  Type.Object({ id: Type.String({ minLength: 1 }), status: DeliveryStatus }),
);
export type ResentDelivery = Static<typeof ResentDelivery>;

export const AlertDeliveryList = listOf(AlertDelivery);
export type AlertDeliveryList = Static<typeof AlertDeliveryList>;

export const AlertsStatus = dataOf(
  Type.Object({
    channels: Type.Array(
      Type.Object({
        name: ChannelName,
        ready: Type.Boolean(),
        problem: nullable(Type.String({ description: "Why the channel is not ready." })),
      }),
      { description: "The channels enabled in the deployment config." },
    ),
    transport: nullable(
      Type.Object(
        {
          name: MailTransportName,
          host: nullable(Type.String()),
          from: Type.String(),
        },
        { description: "The mail transport without secrets; null without a mail channel." },
      ),
    ),
    pending: Type.Integer({ minimum: 0, description: "Deliveries waiting to be sent." }),
    failing: Type.Array(
      Type.Object({
        project: Type.String(),
        name: TargetName,
        channel: ChannelName,
        reason: nullable(Type.String()),
      }),
      { description: "Targets whose last delivery failed, across projects." },
    ),
  }),
);
export type AlertsStatus = Static<typeof AlertsStatus>;
