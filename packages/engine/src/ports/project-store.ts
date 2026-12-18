import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { KeyKind } from "./access";

export type ProjectAccess = {
  id: ProjectID;
  allowedOrigins: string[];
  widgetReports: boolean;
  llmEnabled: boolean;
  replayEnabled: boolean;
};

type Find = (key: string) => EngineReply<Nullable<ProjectAccess>>;

export type ProjectStore = {
  byPublicKey: Find;
  bySecretHash: Find;
  markUsed: (id: ProjectID, kind: KeyKind, at: Date, origin: Nullable<string>) => EngineReply<void>;
};
