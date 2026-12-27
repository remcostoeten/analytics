import { and, asc, eq, inArray, isNull, max, sql } from "drizzle-orm";

import {
  apiTokens,
  authMember,
  authOrganization,
  authSession,
  authUser,
  dashboardUsers,
  deletedProjects,
  projects,
} from "../db/schema";
import type {
  AlertStore,
  ActionStore,
  SegmentStore,
  ShareLinkStore,
  SourceMapIndex,
  InsightStore,
  AnnotationStore,
  AuditStore,
  AnomalySource,
  AnomalyStore,
  GoogleConnectionStore,
  Membership,
  MemberRecord,
  MemberStore,
  ProjectAdmin,
  ProjectRecord,
  QueryLog,
  QueryRunner,
  ReadStore,
  SavedQueryStore,
  LlmStore,
  ReleaseStore,
  ReplayIndex,
  SpeedStore,
  IssueStore,
  OpsStore,
  RealtimeFeed,
  DetailStore,
  LogStore,
  TokenRecord,
  TokenStore,
  PrivacyStore,
  WidgetStore,
} from "../ports";
import { queryRunner } from "../query/runner";
import type { Transact } from "../query/runner";
import type { Database } from "./drizzle";
import { webCryptoHasher } from "./system";

export type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";
import { drizzleAlerts } from "./drizzle-alerts";
import { drizzleAnnotations } from "./drizzle-annotations";
import { drizzleAudit } from "./drizzle-audit";
import { drizzleActions } from "./drizzle-actions";
import { drizzleSegments } from "./drizzle-segments";
import { drizzleShareLinks } from "./drizzle-share-links";
import { drizzleSourceMaps } from "./drizzle-source-maps";
import { drizzleInsights } from "./drizzle-insights";
import { drizzleAnomalies } from "./drizzle-anomalies";
import { drizzleAnomalyStore } from "./drizzle-anomaly-store";
import { drizzleDetails } from "./drizzle-details";
import { drizzleFeed } from "./drizzle-feed";
import { drizzleGoogle } from "./drizzle-google";
import { drizzleIssues } from "./drizzle-issues";
import { drizzleLogs } from "./drizzle-logs";
import { drizzleOps } from "./drizzle-ops";
import { drizzlePrivacy } from "./drizzle-privacy";
import { drizzleLlm } from "./drizzle-llm";
import { drizzleReleases } from "./drizzle-releases";
import { drizzleReplays } from "./drizzle-replay";
import { drizzleSpeed } from "./drizzle-speed";
import { drizzleQueryLog, drizzleSavedQueries, readQuerySecret } from "./drizzle-queries";
import { drizzleReads } from "./drizzle-reads";
import { drizzleWidget } from "./drizzle-widget";

export const organizationId = "org_main";

const projectColumns = {
  id: projects.id,
  name: projects.name,
  domain: projects.domain,
  visibility: projects.visibility,
  publicVisitorData: projects.publicVisitorData,
  sqlEnabled: projects.sqlEnabled,
  widgetReports: projects.widgetReports,
  debugConsole: projects.debugConsole,
  replayEnabled: projects.replayEnabled,
  llmEnabled: projects.llmEnabled,
  privacyPage: projects.privacyPage,
  allowedOrigins: projects.allowedOrigins,
  retentionDays: projects.retentionDays,
  retentionEnabled: projects.retentionEnabled,
  publicKey: projects.publicKey,
  publicKeyUsedAt: projects.publicKeyUsedAt,
  publicKeyUsedOrigin: projects.publicKeyUsedOrigin,
  secretKeyUsedAt: projects.secretKeyUsedAt,
  secretKeyUsedOrigin: projects.secretKeyUsedOrigin,
  orgId: projects.orgId,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
};

const tokenColumns = {
  id: apiTokens.id,
  kind: apiTokens.kind,
  name: apiTokens.name,
  scope: apiTokens.scope,
  projectIds: apiTokens.projectIds,
  lastUsedAt: apiTokens.lastUsedAt,
  expiresAt: apiTokens.expiresAt,
  createdAt: apiTokens.createdAt,
};

const memberColumns = {
  userId: authMember.userId,
  orgId: authMember.organizationId,
  role: authMember.role,
  projectIds: authMember.projectIds,
};

/**
 * @name drizzleProjectAdmin
 * @description The `ProjectAdmin` store on `projects`: find, list by visibility, create, patch,
 * key rotation and removal. Creating an existing id returns null, as does an id whose rows the
 * cleanup job is still purging, and so does changing a project that does not exist. Rotation
 * stores the public key as is and the secret key's hash, stamps that key's creation time and
 * clears that key's last use and the stored key check. `keyState`, `secretMatches` and `recordKeyCheck` read the key
 * creation times and last check, compare a secret key's hash and store a check result. Removal deletes the project row, so its
 * keys and routes stop at once, and records the id in `deleted_projects` for the cleanup job to
 * purge its rows in batches.
 *
 * @example
 * const admin = drizzleProjectAdmin(db);
 * const project = await admin.find("remcostoeten.nl");
 */
export function drizzleProjectAdmin(db: Database): ProjectAdmin {
  return {
    find: (id) =>
      attempt("Could not read the project", async () => {
        const [row] = await db.select(projectColumns).from(projects).where(eq(projects.id, id));
        return row ?? null;
      }),
    list: (visibility) =>
      attempt("Could not list projects", async (): Promise<ProjectRecord[]> => {
        const query = db.select(projectColumns).from(projects);
        return visibility
          ? query.where(eq(projects.visibility, visibility)).orderBy(projects.id)
          : query.orderBy(projects.id);
      }),
    create: (project) =>
      attempt("Could not create the project", async () => {
        const purging = await db
          .select({ id: deletedProjects.id })
          .from(deletedProjects)
          .where(eq(deletedProjects.id, project.id));
        if (purging.length > 0) return null;
        const [row] = await db
          .insert(projects)
          .values(project)
          .onConflictDoNothing({ target: projects.id })
          .returning(projectColumns);
        return row ?? null;
      }),
    update: (id, patch) =>
      attempt("Could not update the project", async () => {
        const [row] = await db
          .update(projects)
          .set({ ...patch, updatedAt: new Date() })
          .where(eq(projects.id, id))
          .returning(projectColumns);
        return row ?? null;
      }),
    rotate: (id, kind, value) =>
      attempt("Could not rotate the key", async () => {
        const rotatedAt = new Date();
        const keys =
          kind === "public"
            ? {
                publicKey: value,
                publicKeyCreatedAt: rotatedAt,
                publicKeyUsedAt: null,
                publicKeyUsedOrigin: null,
              }
            : {
                secretKeyHash: value,
                secretKeyCreatedAt: rotatedAt,
                secretKeyUsedAt: null,
                secretKeyUsedOrigin: null,
              };
        const [row] = await db
          .update(projects)
          .set({ ...keys, keyCheck: null, updatedAt: rotatedAt })
          .where(eq(projects.id, id))
          .returning({ updatedAt: projects.updatedAt });
        return row ? row.updatedAt : null;
      }),
    keyState: (id) =>
      attempt("Could not read the key state", async () => {
        const [row] = await db
          .select({
            publicKeyCreatedAt: projects.publicKeyCreatedAt,
            secretKeyCreatedAt: projects.secretKeyCreatedAt,
            check: projects.keyCheck,
          })
          .from(projects)
          .where(eq(projects.id, id));
        return row ?? null;
      }),
    secretMatches: (id, hash) =>
      attempt("Could not compare the secret key", async () => {
        const rows = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, id), eq(projects.secretKeyHash, hash)));
        return rows.length > 0;
      }),
    recordKeyCheck: (id, check) =>
      attempt("Could not store the key check", async () => {
        const rows = await db
          .update(projects)
          .set({ keyCheck: check })
          .where(eq(projects.id, id))
          .returning({ id: projects.id });
        return rows.length > 0;
      }),
    remove: (id) =>
      attempt("Could not delete the project", async () => {
        const rows = await db
          .delete(projects)
          .where(eq(projects.id, id))
          .returning({ id: projects.id });
        if (rows.length === 0) return false;
        await db.insert(deletedProjects).values({ id }).onConflictDoNothing();
        return true;
      }),
  };
}

/**
 * @name drizzleTokens
 * @description The `TokenStore` on `api_tokens`. Tokens are looked up by their sha256 hash, never
 * read back in full, listed per kind (`api` or the short-lived `widget` tokens), and revoking
 * deletes the row.
 *
 * @example
 * const tokens = drizzleTokens(db);
 * const token = await tokens.byHash(await hasher.sha256(bearer));
 */
export function drizzleTokens(db: Database): TokenStore {
  return {
    byHash: (hash) =>
      attempt("Could not read the token", async () => {
        const [row] = await db
          .select(tokenColumns)
          .from(apiTokens)
          .where(eq(apiTokens.tokenHash, hash));
        return row ?? null;
      }),
    list: (kind) =>
      attempt("Could not list tokens", async (): Promise<TokenRecord[]> =>
        db
          .select(tokenColumns)
          .from(apiTokens)
          .where(eq(apiTokens.kind, kind))
          .orderBy(apiTokens.createdAt),
      ),
    create: (token) =>
      attempt("Could not create the token", async () => {
        const [row] = await db.insert(apiTokens).values(token).returning(tokenColumns);
        if (!row) throw new Error("The insert returned no row");
        return row;
      }),
    revoke: (id) =>
      attempt("Could not revoke the token", async () => {
        const rows = await db
          .delete(apiTokens)
          .where(eq(apiTokens.id, id))
          .returning({ id: apiTokens.id });
        return rows.length > 0;
      }),
    touch: (id, at) =>
      attempt("Could not update the token", async () => {
        await db.update(apiTokens).set({ lastUsedAt: at }).where(eq(apiTokens.id, id));
      }),
  };
}

/**
 * @name drizzleMembers
 * @description The `MemberStore`: the `dashboard_users` sign-in allowlist, GitHub logins with the
 * role and projects granted to each, and membership of the single organization. An entry with a
 * GitHub id only admits that id, so a renamed account's old login cannot be claimed by someone
 * else; an entry without one takes the id of the first sign-in. The first user to join creates the
 * organization as its owner and claims the projects without one; later users join with the role
 * and projects of their entry. Changing an entry also changes the member it belongs to, and
 * removing one deletes the account and its sessions.
 *
 * @example
 * const members = drizzleMembers(db);
 * const membership = await members.join(user.id, "remcostoeten", "1234");
 */
export function drizzleMembers(db: Database): MemberStore {
  async function membership(userId: string): Promise<Membership | null> {
    const [row] = await db
      .select(memberColumns)
      .from(authMember)
      .where(eq(authMember.userId, userId));
    return row ?? null;
  }

  const entryColumns = {
    login: dashboardUsers.githubLogin,
    githubId: dashboardUsers.githubId,
    role: dashboardUsers.role,
    projectIds: dashboardUsers.projectIds,
    addedAt: dashboardUsers.addedAt,
    memberRole: authMember.role,
    memberProjectIds: authMember.projectIds,
    memberId: authMember.id,
    userId: authUser.id,
  };

  function entries() {
    return db
      .select(entryColumns)
      .from(dashboardUsers)
      .leftJoin(
        authUser,
        sql`lower(${authUser.githubLogin}) = lower(${dashboardUsers.githubLogin})`,
      )
      .leftJoin(authMember, eq(authMember.userId, authUser.id));
  }

  type EntryRow = Awaited<ReturnType<typeof entries>>[number];

  async function records(rows: EntryRow[]): Promise<MemberRecord[]> {
    const userIds = rows.flatMap((row) => (row.userId === null ? [] : [row.userId]));
    const sessions =
      userIds.length === 0
        ? []
        : await db
            .select({ userId: authSession.userId, last: max(authSession.createdAt) })
            .from(authSession)
            .where(inArray(authSession.userId, userIds))
            .groupBy(authSession.userId);
    const lastSignIn = new Map(sessions.map((row) => [row.userId, row.last]));
    return rows.map((row) => {
      const joined = row.memberId !== null;
      return {
        login: row.login,
        githubId: row.githubId,
        role: joined ? (row.memberRole ?? row.role) : row.role,
        projectIds: joined ? row.memberProjectIds : row.projectIds,
        joined,
        addedAt: row.addedAt,
        lastSignInAt: (row.userId === null ? null : lastSignIn.get(row.userId)) ?? null,
      };
    });
  }

  function byLogin(login: string) {
    return sql`lower(${dashboardUsers.githubLogin}) = ${login.toLowerCase()}`;
  }

  async function entryOf(login: string) {
    const rows = await entries().where(byLogin(login));
    const [found] = await records(rows);
    return found ?? null;
  }

  return {
    allowedLogin: (login, githubId) =>
      attempt("Could not read the allowlist", async () => {
        const [row] = await db
          .select({ githubId: dashboardUsers.githubId })
          .from(dashboardUsers)
          .where(byLogin(login));
        if (!row) return false;
        return row.githubId === null || githubId === null || row.githubId === githubId;
      }),
    loginOf: (userId) =>
      attempt("Could not read the user", async () => {
        const [row] = await db
          .select({ login: authUser.githubLogin })
          .from(authUser)
          .where(eq(authUser.id, userId));
        return row?.login ?? null;
      }),
    membership: (userId) => attempt("Could not read the membership", () => membership(userId)),
    join: (userId, login, githubId) =>
      attempt("Could not add the member", async () => {
        const existing = await membership(userId);
        if (existing) return existing;
        const [grant] = await db
          .select({ role: dashboardUsers.role, projectIds: dashboardUsers.projectIds })
          .from(dashboardUsers)
          .where(byLogin(login));
        const created = await db
          .insert(authOrganization)
          .values({ id: organizationId, name: login, slug: "main" })
          .onConflictDoNothing()
          .returning({ id: authOrganization.id });
        const owner = created.length > 0;
        await db
          .insert(authMember)
          .values({
            id: `mem_${crypto.randomUUID()}`,
            organizationId,
            userId,
            role: owner ? "owner" : (grant?.role ?? "viewer"),
            projectIds: owner ? null : (grant?.projectIds ?? []),
          })
          .onConflictDoNothing();
        if (githubId !== null) {
          await db
            .update(dashboardUsers)
            .set({ githubId })
            .where(sql`${byLogin(login)} AND ${dashboardUsers.githubId} IS NULL`);
        }
        if (owner) {
          await db.update(projects).set({ orgId: organizationId }).where(isNull(projects.orgId));
        }
        const joined = await membership(userId);
        if (!joined) throw new Error("The membership was not stored");
        return joined;
      }),
    list: () =>
      attempt("Could not list the members", async () => {
        return records(await entries().orderBy(asc(dashboardUsers.addedAt)));
      }),
    find: (login) => attempt("Could not read the member", () => entryOf(login)),
    allow: (member) =>
      attempt("Could not allow the member", async () => {
        const added = await db
          .insert(dashboardUsers)
          .values({
            githubLogin: member.login,
            githubId: member.githubId,
            role: member.role,
            projectIds: member.projectIds,
          })
          .onConflictDoNothing()
          .returning({ login: dashboardUsers.githubLogin });
        return added.length > 0;
      }),
    change: (login, patch) =>
      attempt("Could not change the member", async () => {
        const current = await entryOf(login);
        if (!current) return null;
        const changes = {
          ...(patch.role === undefined ? {} : { role: patch.role }),
          ...(patch.projectIds === undefined ? {} : { projectIds: patch.projectIds }),
        };
        if (Object.keys(changes).length === 0) return current;
        await db.update(dashboardUsers).set(changes).where(byLogin(login));
        await db
          .update(authMember)
          .set(changes)
          .where(
            sql`${authMember.userId} IN (SELECT ${authUser.id} FROM ${authUser} WHERE lower(${authUser.githubLogin}) = ${login.toLowerCase()})`,
          );
        return entryOf(login);
      }),
    remove: (login) =>
      attempt("Could not remove the member", async () => {
        const removed = await db
          .delete(dashboardUsers)
          .where(byLogin(login))
          .returning({ login: dashboardUsers.githubLogin });
        await db
          .delete(authUser)
          .where(sql`lower(${authUser.githubLogin}) = ${login.toLowerCase()}`);
        return removed.length > 0;
      }),
    transfer: (from, to) =>
      attempt("Could not transfer the ownership", async () => {
        const target = await entryOf(to);
        if (!target?.joined) return null;
        const login = target.login.toLowerCase();
        const targetUser = sql`(SELECT ${authUser.id} FROM ${authUser} WHERE lower(${authUser.githubLogin}) = ${login} LIMIT 1)`;
        const moved = await db
          .update(authMember)
          .set({
            role: sql`CASE WHEN ${authMember.userId} = ${from} THEN 'admin' ELSE 'owner' END`,
            projectIds: null,
          })
          .where(
            sql`${authMember.userId} IN (${from}, ${targetUser}) AND EXISTS (SELECT 1 FROM auth_member AS holder WHERE holder.user_id = ${from} AND holder.role = 'owner')`,
          )
          .returning({ userId: authMember.userId });
        if (moved.length !== 2) return null;
        await db
          .update(dashboardUsers)
          .set({ role: "admin", projectIds: null })
          .where(
            sql`lower(${dashboardUsers.githubLogin}) IN (${login}, (SELECT lower(${authUser.githubLogin}) FROM ${authUser} WHERE ${authUser.id} = ${from}))`,
          );
        return entryOf(login);
      }),
  };
}

export type Access = {
  db: Database;
  projects: ProjectAdmin;
  tokens: TokenStore;
  members: MemberStore;
  audit: AuditStore;
  reads: ReadStore;
  details: DetailStore;
  feed: RealtimeFeed;
  queries: QueryRunner;
  queryLog: QueryLog;
  savedQueries: SavedQueryStore;
  annotations: AnnotationStore;
  actions: ActionStore;
  segments: SegmentStore;
  shares: ShareLinkStore;
  sourceMaps: SourceMapIndex;
  insights: InsightStore;
  anomalies: AnomalyStore;
  anomalySource: AnomalySource;
  speed: SpeedStore;
  releases: ReleaseStore;
  llm: LlmStore;
  replays: ReplayIndex;
  issues: IssueStore;
  ops: OpsStore;
  alerts: AlertStore;
  logs: LogStore;
  widget: WidgetStore;
  privacy: PrivacyStore;
  google: GoogleConnectionStore;
};

/**
 * @name accessOn
 * @description The project, token, member and read stores, the live feed, the log lines, the
 * widget reads, the traffic anomalies with their event source and the SQL console on one Drizzle database, with the database for Better Auth's adapter. Console queries run through
 * `transact`, the driver's read-only transaction, with a 10-second timeout and 10,000 rows.
 *
 * @example
 * const access = accessOn(drizzle(client), pgliteTransact(client));
 */
export function accessOn(db: Database, transact: Transact, now?: () => Date): Access {
  return {
    db,
    projects: drizzleProjectAdmin(db),
    tokens: drizzleTokens(db),
    members: drizzleMembers(db),
    audit: drizzleAudit(db),
    reads: drizzleReads(db),
    details: drizzleDetails(db),
    feed: drizzleFeed(db, { pollMs: 5000, now }),
    queries: queryRunner(transact, () => readQuerySecret(db), webCryptoHasher(), {
      timeoutMs: 10_000,
      maxRows: 10_000,
    }),
    queryLog: drizzleQueryLog(db),
    savedQueries: drizzleSavedQueries(db),
    annotations: drizzleAnnotations(db),
    actions: drizzleActions(db),
    segments: drizzleSegments(db),
    shares: drizzleShareLinks(db),
    sourceMaps: drizzleSourceMaps(db),
    insights: drizzleInsights(db),
    anomalies: drizzleAnomalyStore(db),
    anomalySource: drizzleAnomalies(db),
    speed: drizzleSpeed(db),
    releases: drizzleReleases(db),
    llm: drizzleLlm(db),
    replays: drizzleReplays(db),
    issues: drizzleIssues(db),
    ops: drizzleOps(db),
    alerts: drizzleAlerts(db),
    logs: drizzleLogs(db, { pollMs: 5000 }),
    widget: drizzleWidget(db),
    privacy: drizzlePrivacy(db),
    google: drizzleGoogle(db),
  };
}
