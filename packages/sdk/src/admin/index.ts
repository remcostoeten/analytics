export type {
  AnnotationChanges,
  AnnotationDate,
  AnnotationInput,
  AnnotationsAdmin,
  ReleaseMark,
  ReleasesAdmin,
  WebUrl,
} from "@spoar/client";
export { discord, mail, webhook } from "@spoar/client";
export type {
  AlertsAdmin,
  DiscordTarget,
  Email,
  HttpsUrl,
  IssuesOptions,
  MailTarget,
  Recipients,
  Subscription,
  Target,
  UniqueNames,
  WebhookTarget,
} from "@spoar/client";
export { createAdmin } from "./create-admin";
export type {
  Admin,
  AdminBreakdownOptions,
  AdminLifecycleOptions,
  AdminReadOptions,
  AdminTimeseriesOptions,
  ReadsAdmin,
} from "./create-admin";
export type { AdminError, AdminErrorCode, AdminOptions, AdminResult } from "./types";
