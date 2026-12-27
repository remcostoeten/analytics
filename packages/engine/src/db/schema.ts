import {
  annotationKinds,
  annotationSources,
  anomalyDirections,
  anomalyMetrics,
  anomalyStatuses,
  chartTypes,
  deliveryStatuses,
  errorRuleFields,
  grantedRoles,
  issueLevels,
  issueStatuses,
  jobStatuses,
  lineKinds,
  lineLevels,
  lineSources,
  queryActorKinds,
  roles,
  tokenScopes,
  visibilities,
  vitalMetrics,
  vitalRatings,
} from "@spoar/contract";
import type {
  ActionMatcher,
  ActionTrigger,
  AuditAction,
  AuditDetail,
  BoardItem,
  BotReason,
  ChartType,
  InsightKind,
  InsightQuery,
  QuietHours,
  SegmentFilters,
} from "@spoar/contract";
import {
  bigint,
  bigserial,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import type { Explanation } from "../anomalies/explain";
import type { KeyCheckRecord } from "../ports/access";
import { baseEntity, timestamps } from "./columns";

export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    projectId: text("project_id").notNull(),
    type: text("type").notNull().default("pageview"),
    name: text("name"),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow(),
    path: text("path"),
    route: text("route"),
    referrer: text("referrer"),
    referrerDomain: text("referrer_domain"),
    channel: text("channel"),
    origin: text("origin"),
    host: text("host"),
    isLocalhost: boolean("is_localhost").default(false),
    isPreview: boolean("is_preview").default(false),
    botDetected: boolean("bot_detected").default(false),
    botScore: smallint("bot_score").notNull().default(0),
    botReasons: text("bot_reasons").array().$type<BotReason[]>().notNull().default([]),
    botSignals: jsonb("bot_signals"),
    isInternal: boolean("is_internal").default(false),
    ua: text("ua"),
    lang: text("lang"),
    deviceType: text("device_type"),
    ipHash: text("ip_hash"),
    visitorId: text("visitor_id"),
    sessionId: text("session_id"),
    country: text("country"),
    region: text("region"),
    city: text("city"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    timezone: text("timezone"),
    postalCode: text("postal_code"),
    continent: text("continent"),
    asn: integer("asn"),
    asOrg: text("as_org"),
    fingerprint: text("fingerprint"),
    schemaVersion: smallint("schema_version").notNull().default(0),
    issueId: bigint("issue_id", { mode: "bigint" }),
    meta: jsonb("meta"),
  },
  (table) => [
    uniqueIndex("events_fingerprint_uidx").on(table.fingerprint),
    index("events_project_ts_type_idx").on(table.projectId, table.ts, table.type),
    index("events_project_received_idx").on(table.projectId, table.receivedAt, table.id),
    index("events_project_name_ts_idx").on(table.projectId, table.name, table.ts),
    index("events_project_route_ts_idx").on(table.projectId, table.route, table.ts),
    index("events_visitor_idx").on(table.visitorId),
    index("events_session_idx").on(table.sessionId),
  ],
);

export const visitors = pgTable(
  "visitors",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    projectId: text("project_id").notNull().default("default"),
    fingerprint: text("fingerprint").notNull(),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
    visitCount: integer("visit_count").notNull().default(1),
    isInternal: boolean("is_internal").notNull().default(false),
    deviceType: text("device_type"),
    os: text("os"),
    osVersion: text("os_version"),
    browser: text("browser"),
    browserVersion: text("browser_version"),
    screenResolution: text("screen_resolution"),
    timezone: text("timezone"),
    language: text("language"),
    country: text("country"),
    region: text("region"),
    city: text("city"),
    ipHash: text("ip_hash"),
    ua: text("ua"),
    meta: jsonb("meta"),
  },
  (table) => [
    uniqueIndex("idx_visitors_project_fingerprint").on(table.projectId, table.fingerprint),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    projectId: text("project_id").notNull(),
    sessionId: text("session_id").notNull(),
    visitorId: text("visitor_id"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }).notNull().defaultNow(),
    entryPath: text("entry_path"),
    exitPath: text("exit_path"),
    entryRoute: text("entry_route"),
    exitRoute: text("exit_route"),
    referrer: text("referrer"),
    channel: text("channel"),
    utmSource: text("utm_source"),
    utmCampaign: text("utm_campaign"),
    pageviews: integer("pageviews").notNull().default(0),
    events: integer("events").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    isBounce: boolean("is_bounce").notNull().default(true),
    botScore: smallint("bot_score").notNull().default(0),
    country: text("country"),
    deviceType: text("device_type"),
    isInternal: boolean("is_internal").notNull().default(false),
  },
  (table) => [
    uniqueIndex("sessions_project_session_uidx").on(table.projectId, table.sessionId),
    index("idx_sessions_project_started").on(table.projectId, table.startedAt),
    index("idx_sessions_visitor").on(table.visitorId),
  ],
);

export const rollupDaily = pgTable(
  "rollup_daily",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    projectId: text("project_id").notNull(),
    day: date("day").notNull(),
    dimension: text("dimension").notNull(),
    dimValue: text("dim_value").notNull().default(""),
    route: text("route"),
    pageviews: integer("pageviews").notNull().default(0),
    events: integer("events").notNull().default(0),
    visitors: integer("visitors").notNull().default(0),
    sessions: integer("sessions").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rollup_daily_uidx").on(
      table.projectId,
      table.day,
      table.dimension,
      table.dimValue,
    ),
  ],
);

export const dashboardUsers = pgTable("dashboard_users", {
  githubLogin: text("github_login").primaryKey(),
  githubId: text("github_id"),
  role: text("role", { enum: grantedRoles }).notNull().default("viewer"),
  projectIds: text("project_ids").array().default([]),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projects = pgTable("projects", {
  ...baseEntity(),
  name: text("name").notNull(),
  domain: text("domain").notNull(),
  visibility: text("visibility", { enum: visibilities }).notNull().default("public"),
  publicVisitorData: boolean("public_visitor_data").notNull().default(false),
  allowedOrigins: text("allowed_origins").array().notNull().default([]),
  publicKey: text("public_key").notNull().unique(),
  secretKeyHash: text("secret_key_hash").notNull(),
  retentionDays: integer("retention_days").notNull().default(90),
  retentionEnabled: boolean("retention_enabled").notNull().default(false),
  orgId: text("org_id").references(() => authOrganization.id, { onDelete: "set null" }),
  sqlEnabled: boolean("sql_enabled").notNull().default(true),
  widgetReports: boolean("widget_reports").notNull().default(false),
  debugConsole: boolean("debug_console").notNull().default(false),
  replayEnabled: boolean("replay_enabled").notNull().default(false),
  llmEnabled: boolean("llm_enabled").notNull().default(false),
  privacyPage: boolean("privacy_page").notNull().default(false),
  publicKeyUsedAt: timestamp("public_key_used_at", { withTimezone: true }),
  publicKeyUsedOrigin: text("public_key_used_origin"),
  secretKeyUsedAt: timestamp("secret_key_used_at", { withTimezone: true }),
  secretKeyUsedOrigin: text("secret_key_used_origin"),
  publicKeyCreatedAt: timestamp("public_key_created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  secretKeyCreatedAt: timestamp("secret_key_created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  keyCheck: jsonb("key_check").$type<KeyCheckRecord>(),
});

export const deletedProjects = pgTable("deleted_projects", {
  id: text("id").primaryKey(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});

export const apiTokens = pgTable("api_tokens", {
  ...baseEntity(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  scope: text("scope", { enum: tokenScopes }).notNull(),
  projectIds: text("project_ids").array(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  kind: text("kind", { enum: ["api", "widget"] })
    .notNull()
    .default("api"),
});

export const issues = pgTable(
  "issues",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    projectId: text("project_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    title: text("title").notNull(),
    culprit: text("culprit"),
    level: text("level", { enum: issueLevels }).notNull().default("error"),
    status: text("status", { enum: issueStatuses }).notNull().default("open"),
    count: integer("count").notNull().default(0),
    visitors: integer("visitors").notNull().default(0),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull(),
    firstRelease: text("first_release"),
    lastRelease: text("last_release"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    isRegression: boolean("is_regression").notNull().default(false),
    minuteStart: timestamp("minute_start", { withTimezone: true }),
    minuteCount: integer("minute_count").notNull().default(0),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    muteRemaining: integer("mute_remaining"),
    regressedAt: timestamp("regressed_at", { withTimezone: true }),
    alertedAt: timestamp("alerted_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [unique().on(table.projectId, table.fingerprint)],
);

export const errorRules = pgTable(
  "error_rules",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    field: text("field", { enum: errorRuleFields }).notNull(),
    pattern: text("pattern").notNull(),
  },
  (table) => [index("error_rules_project_idx").on(table.projectId)],
);

export const webVitals = pgTable(
  "web_vitals",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").notNull(),
    sessionId: text("session_id"),
    ts: timestamp("ts", { withTimezone: true }).notNull(),
    metric: text("metric", { enum: vitalMetrics }).notNull(),
    value: doublePrecision("value").notNull(),
    rating: text("rating", { enum: vitalRatings }).notNull(),
    route: text("route"),
    path: text("path").notNull(),
    device: text("device").notNull(),
    country: text("country"),
    connection: text("connection"),
    selector: text("selector"),
    sampleRate: real("sample_rate").notNull().default(1),
    navigationType: text("navigation_type"),
    botScore: smallint("bot_score").notNull().default(0),
    isInternal: boolean("is_internal").notNull().default(false),
    isPreview: boolean("is_preview").notNull().default(false),
    release: text("release"),
  },
  (table) => [
    index("web_vitals_project_metric_ts_idx").on(table.projectId, table.metric, table.ts),
    index("web_vitals_project_release_ts_idx").on(table.projectId, table.release, table.ts),
  ],
);

export const rollupVitals = pgTable(
  "rollup_vitals",
  {
    projectId: text("project_id").notNull(),
    day: date("day").notNull(),
    route: text("route").notNull().default(""),
    device: text("device").notNull(),
    metric: text("metric").notNull(),
    samples: integer("samples").notNull(),
    p50: doublePrecision("p50"),
    p75: doublePrecision("p75"),
    p90: doublePrecision("p90"),
    p95: doublePrecision("p95"),
    p99: doublePrecision("p99"),
    good: integer("good").notNull(),
    needsImprovement: integer("needs_improvement").notNull(),
    poor: integer("poor").notNull(),
    buckets: jsonb("buckets").$type<{ [bucket: string]: number }>(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.day, table.route, table.device, table.metric] }),
  ],
);

export const authUser = pgTable("auth_user", {
  ...baseEntity(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  githubLogin: text("github_login"),
  githubId: text("github_id"),
});

export const authOrganization = pgTable("auth_organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const authSession = pgTable("auth_session", {
  ...baseEntity(),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  activeOrganizationId: text("active_organization_id"),
});

export const authAccount = pgTable("auth_account", {
  ...baseEntity(),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
});

export const authVerification = pgTable("auth_verification", {
  ...baseEntity(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const authRateLimit = pgTable("auth_rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const authMember = pgTable("auth_member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => authOrganization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => authUser.id, { onDelete: "cascade" }),
  role: text("role", { enum: roles }).notNull().default("viewer"),
  projectIds: text("project_ids").array(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const authInvitation = pgTable("auth_invitation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => authOrganization.id, { onDelete: "cascade" }),
  inviterId: text("inviter_id")
    .notNull()
    .references(() => authUser.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const queryRuns = pgTable(
  "query_runs",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    actorKind: text("actor_kind", { enum: queryActorKinds }).notNull(),
    actorId: text("actor_id").notNull(),
    projectIds: text("project_ids").array().notNull(),
    statement: text("statement").notNull(),
    durationMs: integer("duration_ms"),
    rowCount: integer("row_count"),
    blocked: boolean("blocked").notNull().default(false),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("query_runs_actor_idx").on(table.actorKind, table.actorId, table.createdAt)],
);

export const savedQueries = pgTable("saved_queries", {
  ...baseEntity(),
  name: text("name").notNull(),
  sql: text("sql").notNull(),
  description: text("description"),
  chart: text("chart", { enum: chartTypes }),
  createdByKind: text("created_by_kind", { enum: queryActorKinds }).notNull(),
  createdById: text("created_by_id").notNull(),
});

export const querySecret = pgTable("query_secret", {
  id: boolean("id").primaryKey().default(true),
  secret: text("secret").notNull(),
});

export const schemaMigrations = pgTable("schema_migrations", {
  name: text("name").primaryKey(),
  checksum: text("checksum").notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.windowStart] })],
);

export const ingestCounts = pgTable("ingest_counts", {
  hourStart: timestamp("hour_start", { withTimezone: true }).primaryKey(),
  requests: integer("requests").notNull().default(0),
  accepted: integer("accepted").notNull().default(0),
  duplicates: integer("duplicates").notNull().default(0),
  rejected: integer("rejected").notNull().default(0),
  rateLimited: integer("rate_limited").notNull().default(0),
});

export const jobRuns = pgTable(
  "job_runs",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    job: text("job").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: jobStatuses }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    rowsWritten: integer("rows_written"),
    rowsDeleted: integer("rows_deleted"),
    message: text("message"),
  },
  (table) => [index("job_runs_job_idx").on(table.job, table.startedAt)],
);

export const speedChecks = pgTable(
  "speed_checks",
  {
    projectId: text("project_id").notNull(),
    metric: text("metric").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    ours: doublePrecision("ours"),
    crux: doublePrecision("crux"),
    gap: doublePrecision("gap"),
    flagged: boolean("flagged").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.metric] })],
);

export const alertTargets = pgTable(
  "alert_targets",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    channel: text("channel").notNull(),
    events: text("events").array().notNull(),
    settings: jsonb("settings").notNull(),
    webhookSecret: text("webhook_secret"),
    enabled: boolean("enabled").notNull().default(true),
    quiet: jsonb("quiet").$type<QuietHours>(),
  },
  (table) => [unique().on(table.projectId, table.name)],
);

export const alertDeliveries = pgTable(
  "alert_deliveries",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    targetId: text("target_id").notNull(),
    eventName: text("event_name").notNull(),
    subjectId: text("subject_id").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status", { enum: deliveryStatuses }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.targetId, table.eventName, table.subjectId),
    index("alert_deliveries_target_idx").on(table.targetId, table.createdAt),
  ],
);

export const annotations = pgTable(
  "annotations",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    title: text("title").notNull(),
    date: timestamp("date", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }),
    kind: text("kind", { enum: annotationKinds }).notNull().default("other"),
    note: text("note"),
    url: text("url"),
    source: text("source", { enum: annotationSources }).notNull().default("manual"),
  },
  (table) => [
    index("annotations_project_date_idx").on(table.projectId, table.date, table.id),
    uniqueIndex("annotations_auto_release_idx")
      .on(table.projectId, table.title)
      .where(sql`source = 'auto' AND kind = 'release'`),
  ],
);

export const logs = pgTable(
  "logs",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    project: text("project").notNull(),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    level: text("level", { enum: lineLevels }).notNull(),
    kind: text("kind", {
      enum: lineKinds,
    }).notNull(),
    source: text("source", { enum: lineSources }).notNull(),
    message: text("message").notNull(),
    data: jsonb("data").notNull().default({}),
    visitor: text("visitor"),
    session: text("session"),
  },
  (table) => [
    index("logs_project_ts_idx").on(table.project, table.ts),
    index("logs_project_id_idx").on(table.project, table.id),
  ],
);

export const replayChunks = pgTable(
  "replay_chunks",
  {
    projectId: text("project_id").notNull(),
    sessionId: text("session_id").notNull(),
    seq: integer("seq").notNull(),
    visitorId: text("visitor_id").notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.sessionId, table.seq] }),
    index("replay_chunks_project_created_idx").on(table.projectId, table.createdAt),
  ],
);

export const trafficAnomalies = pgTable(
  "traffic_anomalies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: text("project_id").notNull(),
    day: date("day").notNull(),
    metric: text("metric", { enum: anomalyMetrics }).notNull(),
    direction: text("direction", { enum: anomalyDirections }).notNull(),
    observed: doublePrecision("observed").notNull(),
    expected: doublePrecision("expected").notNull(),
    low: doublePrecision("low").notNull(),
    high: doublePrecision("high").notNull(),
    score: doublePrecision("score").notNull(),
    explanation: jsonb("explanation").$type<Explanation>().notNull(),
    botShareBefore: doublePrecision("bot_share_before").notNull(),
    botShareAfter: doublePrecision("bot_share_after").notNull(),
    status: text("status", { enum: anomalyStatuses }).notNull().default("open"),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("traffic_anomalies_project_day_metric_idx").on(
      table.projectId,
      table.day,
      table.metric,
    ),
    index("traffic_anomalies_project_day_idx").on(table.projectId, table.day),
  ],
);

export const googleConnections = pgTable("google_connections", {
  ...baseEntity(),
  sealedToken: text("sealed_token").notNull(),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    actorKind: text("actor_kind", { enum: ["user", "token"] }).notNull(),
    actorId: text("actor_id").notNull(),
    action: text("action").$type<AuditAction>().notNull(),
    target: text("target").notNull(),
    before: jsonb("before").$type<AuditDetail>(),
    after: jsonb("after").$type<AuditDetail>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_log_newest_idx").on(table.createdAt, table.id)],
);

export const actions = pgTable(
  "actions",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    matchers: jsonb("matchers").$type<ActionMatcher[]>().notNull(),
    trigger: jsonb("trigger").$type<ActionTrigger>(),
  },
  (table) => [uniqueIndex("actions_project_name_idx").on(table.projectId, table.name)],
);

export const segments = pgTable(
  "segments",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    filters: jsonb("filters").$type<SegmentFilters>().notNull(),
  },
  (table) => [uniqueIndex("segments_project_name_idx").on(table.projectId, table.name)],
);

export const insights = pgTable(
  "insights",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").$type<InsightKind>().notNull(),
    query: jsonb("query").$type<InsightQuery>().notNull(),
    chart: text("chart").$type<ChartType>(),
    savedQueryId: text("saved_query_id"),
  },
  (table) => [index("insights_project_idx").on(table.projectId, table.name)],
);

export const boards = pgTable(
  "boards",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    items: jsonb("items").$type<BoardItem[]>().notNull(),
    public: boolean("public").notNull().default(false),
  },
  (table) => [index("boards_project_idx").on(table.projectId, table.name)],
);

export const shareLinks = pgTable(
  "share_links",
  {
    ...baseEntity(),
    projectId: text("project_id").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [index("share_links_project_idx").on(table.projectId)],
);

export const sourceMaps = pgTable(
  "source_maps",
  {
    projectId: text("project_id").notNull(),
    release: text("release").notNull(),
    file: text("file").notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.release, table.file] })],
);
