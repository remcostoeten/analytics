export type {
  AnnotationChanges,
  AnnotationDate,
  AnnotationInput,
  AnnotationsAdmin,
  CalendarDate,
  WebUrl,
} from "./admin/annotations";
export type { AnomaliesAdmin } from "./admin/anomalies";
export type { ProjectsAdmin } from "./admin/projects";
export type { ReleaseMark, ReleasesAdmin } from "./admin/releases";
export type { SqlAdmin } from "./admin/sql";
export type { JobOptions, SystemAdmin } from "./admin/system";
export type {
  DiscordTarget,
  SlackTarget,
  Email,
  HttpsUrl,
  MailOptions,
  MailTarget,
  Recipients,
  Subscription,
  Target,
  UniqueNames,
  UrlOptions,
  WebhookTarget,
} from "./admin/target-types";
export { discord, mail, slack, webhook } from "./admin/targets";
export type { AlertsAdmin, ExternalAlertInput } from "./admin/targets";
export type { GoogleAdmin } from "./admin/google";
export type { AuditAdmin } from "./admin/audit";
export type { ActionsAdmin } from "./admin/actions";
export type { SegmentsAdmin } from "./admin/segments";
export type { SharesAdmin } from "./admin/shares";
export type { BoardsAdmin, InsightsAdmin } from "./admin/insights";
export type { MembersAdmin } from "./admin/members";
export type { TokensAdmin } from "./admin/tokens";
export type {
  BreakdownRow,
  LiveEvent,
  Period,
  StatsResponse,
  TimeseriesPoint,
  TrafficFilter,
} from "@spoar/contract";
export { createClient } from "./create-client";
export type { Client, ClientBase } from "./create-client";
export type {
  AggregateReads,
  BreakdownOptions,
  LiveEventsOptions,
  RealtimeOptions,
  TimeseriesOptions,
} from "./reads/aggregate";
export type { DetailReads, EventsOptions, PeopleReads, ProjectDetailReads } from "./reads/details";
export type {
  AsDownload,
  DownloadPage,
  DownloadReads,
  ProjectDownloadReads,
} from "./reads/download";
export type {
  ExploreReads,
  HeatmapOptions,
  LifecycleOptions,
  MapOptions,
  PathsOptions,
  RetentionOptions,
  StickinessOptions,
} from "./reads/explore";
export type { AllReads, AllScope, ProjectReads, ProjectScope } from "./reads/index";
export type { IssueReads, IssuesOptions, ProjectIssueReads } from "./reads/issues";
export type {
  AllOnlyReads,
  EventCatalogOptions,
  AnomaliesOptions,
  EventNamesOptions,
  LiveRowsOptions,
  LiveVisitorsOptions,
  LogsOptions,
  ProjectOnlyReads,
  PropKeysOptions,
} from "./reads/project";
export type { ReplayEvent, ReplayReads, ReplaysOptions } from "./reads/replays";
export type { LlmReads } from "./reads/llm";
export type { CompareReleasesOptions, ReleaseReads } from "./reads/releases";
export type { SpeedListOptions, SpeedOptions, SpeedReads } from "./reads/speed";
export { scopeKey, toQuery } from "./scope";
export type { QueryEntry, RouteArgs, RouteName, Scope, ScopeKey } from "./scope";
export type {
  BuiltInDimension,
  BuiltInMetric,
  ClientError,
  ClientErrorCode,
  ClientOptions,
  ClientResult,
  Credentials,
  CustomDimension,
  DateInput,
  Dimension,
  Download,
  DownloadFormat,
  Filters,
  Metric,
  Page,
  PropMetric,
  ReadOptions,
  ScopeState,
} from "./types";
