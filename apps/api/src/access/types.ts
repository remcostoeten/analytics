import type {
  AuditStore,
  Hasher,
  MemberStore,
  ProjectAdmin,
  Role,
  TokenKind,
  TokenScope,
  TokenStore,
} from "@spoar/engine";
import type { Nullable, ProjectID, TokenID, UserID } from "@spoar/shared/semantic";

export type SignedIn = {
  userId: UserID;
  name: string;
  login: Nullable<string>;
  image: Nullable<string>;
  expiresAt: Date;
};

export type SessionReader = (headers: Headers) => Promise<Nullable<SignedIn>>;

export type Caller =
  | { kind: "anonymous" }
  | { kind: "cron" }
  | { kind: "secret"; projectId: ProjectID }
  | { kind: "user"; signedIn: SignedIn; role: Role; projectIds: Nullable<ProjectID[]> }
  | {
      kind: "token";
      tokenId: TokenID;
      tokenKind: TokenKind;
      scope: TokenScope;
      projectIds: Nullable<ProjectID[]>;
    };

export type Level =
  | "public"
  | "project"
  | "detail"
  | "logs"
  | "annotate"
  | "deploy"
  | "alert"
  | "admin"
  | "cron";

export type ProjectLevel = Exclude<Level, "cron">;

export type AccessDeps = {
  projects: ProjectAdmin;
  tokens: TokenStore;
  members: MemberStore;
  audit: AuditStore;
  sessions: SessionReader;
  hasher: Hasher;
  clock: () => Date;
  cronSecret: Nullable<string>;
};
