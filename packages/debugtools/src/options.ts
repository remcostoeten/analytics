import type { Fetcher } from "@spoar/shared/http";
import type { ConsoleGrant } from "@spoar/shared/console";
import type { ProjectID } from "@spoar/shared/semantic";

import type { ConsoleHost } from "./host";
import type { ConsoleSections } from "./sections";
import type { ConsoleData, ConsoleTheme } from "./types";

export type ConsoleAuth = "widget" | "session";

export type LauncherSide = "left" | "right";

export const consoleTabs = ["page", "events", "sql"] as const;

export type ConsoleTab = (typeof consoleTabs)[number];

export type WidgetGrant = Omit<ConsoleGrant, "project">;

export type DebugtoolsOptions = {
  endpoint: string;
  project: ProjectID;
  auth?: ConsoleAuth;
  launcher?: LauncherSide;
  fetch?: Fetcher;
  data?: ConsoleData;
  sections?: ConsoleSections;
  theme?: ConsoleTheme;
  demo?: boolean;
  open?: boolean;
  tabs?: ConsoleTab[];
  host?: ConsoleHost;
};
