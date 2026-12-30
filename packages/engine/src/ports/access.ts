import type {
  GrantedRole,
  KeyCheck,
  KeyCheckState,
  KeyKind,
  Role,
  SecretKeyCheck,
  TokenScope,
  Visibility,
} from "@spoar/contract";
import type { Nullable, ProjectID, TokenID, UserID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type { KeyCheckState, KeyKind, Role, SecretKeyCheck, TokenScope, Visibility };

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

export type KeyCheckRecord = KeyCheck;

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
    | "domain"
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

export type ProjectAdmin = {
  find: (id: ProjectID) => EngineReply<Nullable<ProjectRecord>>;
  list: (visibility: Nullable<Visibility>) => EngineReply<ProjectRecord[]>;
  create: (project: NewProject) => EngineReply<Nullable<ProjectRecord>>;
  update: (id: ProjectID, patch: ProjectPatch) => EngineReply<Nullable<ProjectRecord>>;
  rotate: (id: ProjectID, kind: KeyKind, value: string) => EngineReply<Nullable<Date>>;
  keyState: (id: ProjectID) => EngineReply<Nullable<KeyState>>;
  secretMatches: (id: ProjectID, hash: string) => EngineReply<boolean>;
  recordKeyCheck: (id: ProjectID, check: KeyCheckRecord) => EngineReply<boolean>;
  remove: (id: ProjectID) => EngineReply<boolean>;
};

export type TokenStore = {
  byHash: (hash: string) => EngineReply<Nullable<TokenRecord>>;
  list: (kind: TokenKind) => EngineReply<TokenRecord[]>;
  create: (token: NewToken) => EngineReply<TokenRecord>;
  revoke: (id: TokenID) => EngineReply<boolean>;
  touch: (id: TokenID, at: Date) => EngineReply<void>;
};

export type { GrantedRole };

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
  allowedLogin: (login: string, githubId: Nullable<string>) => EngineReply<boolean>;
  loginOf: (userId: UserID) => EngineReply<Nullable<string>>;
  membership: (userId: UserID) => EngineReply<Nullable<Membership>>;
  join: (userId: UserID, login: string, githubId: Nullable<string>) => EngineReply<Membership>;
  list: () => EngineReply<MemberRecord[]>;
  find: (login: string) => EngineReply<Nullable<MemberRecord>>;
  allow: (member: NewMember) => EngineReply<boolean>;
  change: (login: string, patch: MemberPatch) => EngineReply<Nullable<MemberRecord>>;
  remove: (login: string) => EngineReply<boolean>;
  transfer: (from: UserID, to: string) => EngineReply<Nullable<MemberRecord>>;
};
