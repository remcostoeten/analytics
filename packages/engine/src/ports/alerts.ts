import type {
  AlertEvent,
  AlertEventName,
  ChannelName,
  DeliveryStatus,
  QuietHours,
  TargetChanges,
} from "@spoar/contract";
import type { ID, Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";

export type TargetSettings = {
  mail: { to: string[] };
  webhook: { url: string };
  discord: { url: string };
  slack: { url: string };
};

export type TargetSpec<Name extends ChannelName = ChannelName> = {
  [Channel in Name]: {
    name: string;
    channel: Channel;
    on: AlertEventName[];
    enabled: boolean;
    quiet?: Nullable<QuietHours>;
    settings: TargetSettings[Channel];
  };
}[Name];

export type TargetRecord<Name extends ChannelName = ChannelName> = {
  [Channel in Name]: TargetSpec<Channel> & {
    id: ID;
    projectId: ProjectID;
    secret: Nullable<string>;
    failure: Nullable<string>;
    createdAt: Date;
    updatedAt: Date;
  };
}[Name];

export type QueuedEvent = { event: AlertEvent; subject: string };

export type DeliveryRecord = {
  id: ID;
  targetId: ID;
  target: string;
  channel: ChannelName;
  event: AlertEvent;
  subject: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: Nullable<Date>;
  lastError: Nullable<string>;
  sentAt: Nullable<Date>;
  createdAt: Date;
};

export type DeliveryBatch<Name extends ChannelName = ChannelName> = {
  target: TargetRecord<Name>;
  deliveries: DeliveryRecord[];
};

export type DeliveryOutcome = {
  id: ID;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: Nullable<Date>;
  error: Nullable<string>;
  at: Date;
};

export type { TargetChanges };

export type FailingTarget = {
  projectId: ProjectID;
  name: string;
  channel: ChannelName;
  reason: Nullable<string>;
};

export type AlertStore = {
  targets: (project: ProjectID) => EngineReply<TargetRecord[]>;
  target: (project: ProjectID, name: string) => EngineReply<Nullable<TargetRecord>>;
  syncTargets: (project: ProjectID, targets: TargetSpec[]) => EngineReply<TargetChanges>;
  saveTarget: (project: ProjectID, target: TargetSpec) => EngineReply<TargetChanges>;
  removeTarget: (project: ProjectID, name: string) => EngineReply<boolean>;
  rotateSecret: (project: ProjectID, name: string) => EngineReply<Nullable<string>>;
  subscribed: (event: AlertEventName, channels: ChannelName[]) => EngineReply<ProjectID[]>;
  queue: (
    events: QueuedEvent[],
    channels: ChannelName[],
    now: Date,
  ) => EngineReply<{ queued: number }>;
  due: (now: Date, limit: number) => EngineReply<DeliveryBatch[]>;
  settle: (outcomes: DeliveryOutcome[]) => EngineReply<null>;
  resend: (project: ProjectID, delivery: ID, now: Date) => EngineReply<boolean>;
  deliveries: (
    project: ProjectID,
    status: Nullable<DeliveryStatus>,
    page: Offset,
  ) => EngineReply<Counted<DeliveryRecord>>;
  pending: () => EngineReply<number>;
  failing: () => EngineReply<FailingTarget[]>;
};
