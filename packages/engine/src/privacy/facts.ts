import type { BuiltInEvent, PrivacyFact, PrivacyFactGroup } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { ProjectRecord } from "../ports";

export type PrivacySettings = Pick<
  ProjectRecord,
  "retentionEnabled" | "retentionDays" | "replayEnabled" | "llmEnabled"
>;

export type PrivacyDeployment = {
  hosting: Nullable<string>;
  database: Nullable<string>;
  contact: Nullable<string>;
};

type ObservedFact = { id: string; events: readonly BuiltInEvent[]; statement: string };

export const privacyGroups: readonly PrivacyFactGroup[] = [
  "collected",
  "not-collected",
  "storage",
  "runs",
  "choices",
];

export const observedWindowDays = 30;

const observedFacts: readonly ObservedFact[] = [
  {
    id: "errors",
    events: ["error"],
    statement:
      "Script errors on the site are recorded. Query strings, email addresses, tokens and long numbers are removed from error messages before they are sent.",
  },
  {
    id: "speed-insights",
    events: ["web_vital"],
    statement: "Page load and interaction timings are recorded to measure the site's speed.",
  },
  {
    id: "autocapture",
    events: ["autocapture"],
    statement:
      "Clicks and other interactions with page elements are recorded, with the element and up to 64 characters of its text. Values typed into fields are never read.",
  },
  {
    id: "outbound-links",
    events: ["outbound_click", "file_download"],
    statement: "Clicks on links to other sites and file downloads are recorded with the link.",
  },
  {
    id: "forms",
    events: ["form_submit"],
    statement:
      "Form submissions are recorded with the form's name and the path it posts to. Values typed into fields are never read.",
  },
];

/**
 * @name observedEvents
 * @description Every built-in event name an observed privacy fact depends on, for the store to
 * check against the last 30 days of events.
 *
 * @example
 * await store.observed(project.id, observedEvents, since);
 */
export const observedEvents: readonly BuiltInEvent[] = observedFacts.flatMap((fact) => fact.events);

function always(): PrivacyFact[] {
  return [
    {
      id: "ip-address",
      group: "collected",
      source: "always",
      statement:
        "Your IP address is used to look up an approximate location and to make a hash with a salt that changes every day. The address itself is never stored, and the hash cannot link visits across days.",
    },
    {
      id: "no-cookies",
      group: "not-collected",
      source: "always",
      statement: "No cookies are set to recognise you.",
    },
    {
      id: "browser-storage",
      group: "storage",
      source: "always",
      statement:
        "The site's script keeps a random visitor id in local storage and a session id in session storage that ends after 30 minutes without activity. It writes neither while tracking is not allowed.",
    },
  ];
}

function settings(project: PrivacySettings): PrivacyFact[] {
  return [
    {
      id: "retention",
      group: "storage",
      source: "setting",
      statement: project.retentionEnabled
        ? `Data is deleted after ${project.retentionDays} days.`
        : "Data is kept until the site owner deletes it.",
    },
    project.replayEnabled
      ? {
          id: "session-replay",
          group: "collected",
          source: "setting",
          statement:
            "Session replay is on, so visits can be recorded and played back, only after a visitor gives consent. Form values are always masked and page text is masked by default.",
        }
      : {
          id: "session-replay",
          group: "not-collected",
          source: "setting",
          statement: "Session replay is off, so no recordings of visits are made.",
        },
    project.llmEnabled
      ? {
          id: "llm-telemetry",
          group: "collected",
          source: "setting",
          statement:
            "LLM telemetry is on, so calls the site makes to language models can be recorded.",
        }
      : {
          id: "llm-telemetry",
          group: "not-collected",
          source: "setting",
          statement: "LLM telemetry is off, so no calls to language models are recorded.",
        },
  ];
}

function observed(seen: readonly BuiltInEvent[]): PrivacyFact[] {
  const arrived = new Set(seen);
  return observedFacts
    .filter((fact) => fact.events.some((name) => arrived.has(name)))
    .map((fact) => ({
      id: fact.id,
      group: "collected",
      source: "observed",
      statement: fact.statement,
    }));
}

function deployed(deployment: PrivacyDeployment): PrivacyFact[] {
  const facts: PrivacyFact[] = [];
  if (deployment.hosting) {
    facts.push({
      id: "hosting",
      group: "runs",
      source: "deployment",
      statement: `Hosting: ${deployment.hosting}`,
    });
  }
  if (deployment.database) {
    facts.push({
      id: "database",
      group: "runs",
      source: "deployment",
      statement: `Database: ${deployment.database}`,
    });
  }
  if (deployment.contact) {
    facts.push({
      id: "contact",
      group: "choices",
      source: "deployment",
      statement: `Questions about this data: ${deployment.contact}`,
    });
  }
  return facts;
}

/**
 * @name privacyFacts
 * @description The privacy facts for one project, in group order: rules that hold for every
 * install, the project's retention, replay and LLM settings, the features whose built-in events
 * arrived in the last 30 days, and the hosting, database and contact the deployment configured.
 * A fact the inputs cannot back is left out.
 *
 * @example
 * privacyFacts(project, ["error"], { hosting: null, database: null, contact: null });
 */
export function privacyFacts(
  project: PrivacySettings,
  seen: readonly BuiltInEvent[],
  deployment: PrivacyDeployment,
): PrivacyFact[] {
  const facts = [...always(), ...settings(project), ...observed(seen), ...deployed(deployment)];
  return privacyGroups.flatMap((group) => facts.filter((fact) => fact.group === group));
}
