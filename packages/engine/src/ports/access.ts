import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID, TokenID, UserID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";

export type Visibility = "public" | "private";
export type Role = "owner" | "admin" | "analyst" | "viewer";
export type TokenScope = "read" | "write" | "sql" | "admin";
export type KeyKind = "public" | "secret";
export type TokenKind = "api" | "widget";

export type ProjectRecord = {
  id: ProjectID;
  name: string;
  domain: string;
  visibility: Visibility;
  publicVisitorData: boolean;
  sqlEnabled: boolean;
  widgetReports: boolean;
  debugConsole: boolean;
  replayEnabled: boolean;
  llmEnabled: boolean;
  privacyPage: boolean;
  allowedOrigins: string[];
  retentionDays: number;
  retentionEnabled: boolean;
  publicKey: string;
  publicKeyUsedAt: Nullable<Date>;
  publicKeyUsedOrigin: Nullable<string>;
  secretKeyUsedAt: Nullable<Date>;
  secretKeyUsedOrigin: Nullable<string>;
  orgId: Nullable<string>;
  createdAt: Date;
  updatedAt: Date;
};

export type KeyCheckState = "connected" | "rejected" | "waiting";
export type SecretKeyCheck = "matches" | "mismatch" | "not-tested";

export type KeyCheckRecord = {
  checkedAt: string;
  state: KeyCheckState;
  accepted: number;
  rejected: number;
  since: string;
  secretKey: SecretKeyCheck;
};

export type KeyState = {
  publicKeyCreatedAt: Date;
  secretKeyCreatedAt: Date;
  check: Nullable<KeyCheckRecord>;
};

export type NewProject = {
  id: ProjectID;
  name: string;
  domain: string;
  visibility: Visibility;
  publicVisitorData: boolean;
  allowedOrigins: string[];
  retentionDays: number;
  retentionEnabled: boolean;
  publicKey: string;
  secretKeyHash: string;
  orgId: Nullable<string>;
};

export type ProjectPatch = Partial<
  Pick<
    ProjectRecord,
    | "name"
    | "visibility"
    | "publicVisitorData"
    | "sqlEnabled"
    | "widgetReports"
    | "debugConsole"
    | "replayEnabled"
    | "llmEnabled"
    | "privacyPage"
    | "allowedOrigins"
    | "retentionDays"
    | "retentionEnabled"
  >
>;

export type Membership = {
  userId: UserID;
  orgId: string;
  role: Role;
  projectIds: Nullable<ProjectID[]>;
};

export type TokenRecord = {
  id: TokenID;
  kind: TokenKind;
  name: string;
  scope: TokenScope;
  projectIds: Nullable<ProjectID[]>;
  lastUsedAt: Nullable<Date>;
  expiresAt: Nullable<Date>;
  createdAt: Date;
};

export type NewToken = Omit<TokenRecord, "lastUsedAt" | "createdAt"> & { tokenHash: string };

type Stored<Value> = Promise<Result<Value, EngineError>>;

export type ProjectAdmin = {
  find: (id: ProjectID) => Stored<Nullable<ProjectRecord>>;
  list: (visibility: Nullable<Visibility>) => Stored<ProjectRecord[]>;
  create: (project: NewProject) => Stored<Nullable<ProjectRecord>>;
  update: (id: ProjectID, patch: ProjectPatch) => Stored<Nullable<ProjectRecord>>;
  rotate: (id: ProjectID, kind: KeyKind, value: string) => Stored<Nullable<Date>>;
  keyState: (id: ProjectID) => Stored<Nullable<KeyState>>;
  secretMatches: (id: ProjectID, hash: string) => Stored<boolean>;
  recordKeyCheck: (id: ProjectID, check: KeyCheckRecord) => Stored<boolean>;
  remove: (id: ProjectID) => Stored<boolean>;
};

export type TokenStore = {
  byHash: (hash: string) => Stored<Nullable<TokenRecord>>;
  list: (kind: TokenKind) => Stored<TokenRecord[]>;
  create: (token: NewToken) => Stored<TokenRecord>;
  revoke: (id: TokenID) => Stored<boolean>;
  touch: (id: TokenID, at: Date) => Stored<void>;
};

export type GrantedRole = Exclude<Role, "owner">;

export type MemberRecord = {
  login: string;
  githubId: Nullable<string>;
  role: Role;
  projectIds: Nullable<ProjectID[]>;
  joined: boolean;
  addedAt: Date;
  lastSignInAt: Nullable<Date>;
};

export type NewMember = {
  login: string;
  githubId: string;
  role: GrantedRole;
  projectIds: Nullable<ProjectID[]>;
};

export type MemberPatch = {
  role?: GrantedRole;
  projectIds?: Nullable<ProjectID[]>;
};

export type MemberStore = {
  allowedLogin: (login: string, githubId: Nullable<string>) => Stored<boolean>;
  loginOf: (userId: UserID) => Stored<Nullable<string>>;
  membership: (userId: UserID) => Stored<Nullable<Membership>>;
  join: (userId: UserID, login: string, githubId: Nullable<string>) => Stored<Membership>;
  list: () => Stored<MemberRecord[]>;
  find: (login: string) => Stored<Nullable<MemberRecord>>;
  allow: (member: NewMember) => Stored<boolean>;
  change: (login: string, patch: MemberPatch) => Stored<Nullable<MemberRecord>>;
  remove: (login: string) => Stored<boolean>;
};
