export type {
  AnnotationChanges,
  AnnotationDate,
  AnnotationInput,
  AnnotationsAdmin,
  ReleaseMark,
  ReleasesAdmin,
  WebUrl,
} from "@spoar/client";
export { discord, mail, slack, webhook } from "@spoar/client";
export type {
  ActionsAdmin,
  SegmentsAdmin,
  BoardsAdmin,
  InsightsAdmin,
  AlertsAdmin,
  Dimension,
  DiscordTarget,
  SlackTarget,
  Email,
  ExternalAlertInput,
  HttpsUrl,
  IssuesOptions,
  MailOptions,
  MailTarget,
  Metric,
  ProjectsAdmin,
  Recipients,
  Subscription,
  Target,
  TokensAdmin,
  UniqueNames,
  UrlOptions,
  WebhookTarget,
} from "@spoar/client";
export { createAdmin } from "./create-admin";
export type {
  Admin,
  AdminBreakdownOptions,
  AdminLifecycleOptions,
  AdminReadOptions,
  AdminStickinessOptions,
  AdminTimeseriesOptions,
  ReadsAdmin,
} from "./create-admin";
export type { AdminError, AdminErrorCode, AdminOptions, AdminResult } from "./types";
