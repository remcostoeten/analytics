import type { LogData, LogValue, RejectedEvent } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EventDraft } from "../draft";
import type { NewLogLine } from "../ports";
import { botLabel } from "../signals/verdict";

export const batchCode = "RA_INGEST_BATCH";
const rejectedCode = "RA_INGEST_REJECTED";
const duplicateCode = "RA_INGEST_DUPLICATE";
export const rateLimitedCode = "RA_RATE_LIMITED";
const originRefusedCode = "RA_ORIGIN_REFUSED";
const verdictCode = "RA_BOT_VERDICT";
const jobCode = "RA_JOB";

// A whole word that is a dotted IPv4 address.
const ipv4Pattern = /^\d{1,3}(?:\.\d{1,3}){3}$/;
// A whole word of hex digits and colons, the alphabet of an IPv6 address.
const ipv6Pattern = /^[0-9a-f:]{2,45}$/i;
// One letter or digit, the characters a bare word starts and ends with.
const wordCharacter = /^[0-9a-z]$/i;
// The field after `events[n]` in a parse error, such as `props` in `events[3].props.plan: ...`.
const fieldPattern = /^events\[\d+\]\.([A-Za-z]+)/;

type RawEvent = { name: Nullable<string>; visitor: Nullable<string>; session: Nullable<string> };

function isEmail(word: string) {
  const at = word.indexOf("@");
  const dot = word.lastIndexOf(".");
  return at > 0 && at === word.lastIndexOf("@") && dot > at + 1 && dot < word.length - 1;
}

function isAddress(word: string) {
  if (ipv4Pattern.test(word)) return true;
  return ipv6Pattern.test(word) && word.split(":").length > 3;
}

function bareWord(word: string) {
  let start = 0;
  let end = word.length;
  while (start < end && !wordCharacter.test(word.charAt(start))) start += 1;
  while (end > start && !wordCharacter.test(word.charAt(end - 1))) end -= 1;
  return word.slice(start, end);
}

function sensitive(word: string) {
  const bare = bareWord(word);
  return isEmail(bare) || isAddress(bare);
}

function scrubbed(value: string) {
  return value.split(/\s+/).some(sensitive) ? "[redacted]" : value;
}

function scrubValue(value: LogValue): LogValue {
  if (typeof value === "string") return scrubbed(value);
  if (Array.isArray(value)) return value.map(scrubbed);
  return value;
}

/**
 * @name scrubData
 * @description Replaces any string in log data that holds an email address or an IP address with
 * `[redacted]`, keeping the keys, so client reports cannot store personal data.
 *
 * @example
 * scrubData({ to: "a@b.nl", count: 2 }); // { to: "[redacted]", count: 2 }
 */
export function scrubData(data: LogData): LogData {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, scrubValue(value)]));
}

/**
 * @name scrubMessage
 * @description A log message with email and IP addresses replaced by `[redacted]`.
 *
 * @example
 * scrubMessage("sent to a@b.nl"); // "sent to [redacted]"
 */
export function scrubMessage(message: string): string {
  return message
    .split(/\s+/)
    .map((word) => (sensitive(word) ? "[redacted]" : word))
    .join(" ");
}

function text(value: unknown): Nullable<string> {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * @name rawEvent
 * @description The name, visitor and session of a raw batch entry when they are strings, read
 * without trusting the rest of it, so a rejected event can still be attributed.
 *
 * @example
 * rawEvent({ name: "signup", visitor: "v1" }); // { name: "signup", visitor: "v1", session: null }
 */
export function rawEvent(raw: unknown): RawEvent {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { name: null, visitor: null, session: null };
  }
  const entries = new Map(Object.entries(raw));
  return {
    name: text(entries.get("name")),
    visitor: text(entries.get("visitor")),
    session: text(entries.get("session")),
  };
}

function base(project: ProjectID, at: Date): Pick<NewLogLine, "project" | "ts" | "source"> {
  return { project, ts: at, source: "api" };
}

/**
 * @name rejectedLine
 * @description The error line for one rejected event: the reason code, its index, the event name
 * and the field the parse error names. Never the event's values.
 *
 * @example
 * rejectedLine("docs", at, rejected, rawEvent(body.events[3]));
 */
export function rejectedLine(
  project: ProjectID,
  at: Date,
  rejected: RejectedEvent,
  raw: RawEvent,
): NewLogLine {
  const field = fieldPattern.exec(rejected.message)?.[1] ?? null;
  return {
    ...base(project, at),
    level: "error",
    kind: "ingest",
    message: `${rejectedCode} ${rejected.message}${raw.name ? ` on ${raw.name}` : ""}`,
    data: {
      code: rejectedCode,
      reason: rejected.code,
      index: rejected.index,
      event: raw.name,
      field,
    },
    visitor: raw.visitor,
    session: raw.session,
  };
}

/**
 * @name batchLines
 * @description The line every stored batch writes once, `ok` when nothing was rejected, with the
 * accepted, duplicate and rejected counts; plus a `warn` line when some events were already
 * stored.
 *
 * @example
 * batchLines("docs", at, { accepted: 12, duplicates: 0, rejected: [] });
 */
export function batchLines(
  project: ProjectID,
  at: Date,
  counts: { accepted: number; duplicates: number; rejected: number },
): NewLogLine[] {
  const batch: NewLogLine = {
    ...base(project, at),
    level: counts.rejected > 0 ? "warn" : "ok",
    kind: "ingest",
    message: `${batchCode} ${counts.accepted} accepted, ${counts.duplicates} duplicates, ${counts.rejected} rejected`,
    data: { code: batchCode, ...counts },
    visitor: null,
    session: null,
  };
  if (counts.duplicates === 0) return [batch];
  return [
    batch,
    {
      ...base(project, at),
      level: "warn",
      kind: "ingest",
      message: `${duplicateCode} ${counts.duplicates} events were already stored`,
      data: { code: duplicateCode, duplicates: counts.duplicates },
      visitor: null,
      session: null,
    },
  ];
}

/**
 * @name rateLimitedLine
 * @description The `warn` line for an ingest request refused by the rate limiter.
 *
 * @example
 * rateLimitedLine("docs", at, 12);
 */
export function rateLimitedLine(
  project: ProjectID,
  at: Date,
  retryAfterSeconds: number,
): NewLogLine {
  return {
    ...base(project, at),
    level: "warn",
    kind: "ingest",
    message: `${rateLimitedCode} retry after ${retryAfterSeconds}s`,
    data: { code: rateLimitedCode, retryAfterSeconds },
    visitor: null,
    session: null,
  };
}

/**
 * @name originRefusedLine
 * @description The `warn` line for an ingest request whose `Origin` is not in the project's
 * allowed origins, with the origin cut to 200 characters and scrubbed.
 *
 * @example
 * originRefusedLine("docs", at, "https://evil.example");
 */
export function originRefusedLine(
  project: ProjectID,
  at: Date,
  origin: Nullable<string>,
): NewLogLine {
  const shown = scrubbed((origin ?? "(none)").slice(0, 200));
  return {
    ...base(project, at),
    level: "warn",
    kind: "ingest",
    message: `${originRefusedCode} ${shown} is not in the allowed origins`,
    data: { code: originRefusedCode, origin: shown },
    visitor: null,
    session: null,
  };
}

/**
 * @name verdictLines
 * @description A `signals` line for each stored draft the bot score marks `suspect` or `bot`, with
 * the score, the verdict and the reasons.
 *
 * @example
 * verdictLines(drafts, at);
 */
export function verdictLines(drafts: EventDraft[], at: Date): NewLogLine[] {
  return drafts.flatMap((draft) => {
    const verdict = botLabel(draft.bot.score);
    if (verdict === "human") return [];
    return [
      {
        project: draft.projectId,
        ts: at,
        level: verdict === "bot" ? "warn" : "info",
        kind: "signals",
        source: "engine",
        message: `${verdictCode} ${verdict} score ${draft.bot.score} on ${draft.event.name}: ${draft.bot.reasons.join(", ")}`,
        data: {
          code: verdictCode,
          verdict,
          score: draft.bot.score,
          reasons: draft.bot.reasons,
          event: draft.event.name,
        },
        visitor: draft.event.visitor,
        session: draft.event.session,
      },
    ];
  });
}

export type AnomalyOutcome = { saved: number } | { failed: string };

function anomalyNote(outcome: AnomalyOutcome) {
  return "saved" in outcome
    ? `, ${outcome.saved} anomalies`
    : `, anomaly check failed: ${scrubbed(outcome.failed)}`;
}

/**
 * @name jobLine
 * @description The `jobs` line a cron run writes for a project: `ok` or `error`, the duration,
 * the rows it wrote and deleted and, for the rollup, how many release annotations it added. With
 * `anomalies`, the line also carries the anomalies saved for the project, or the reason its anomaly
 * check failed, which turns an `ok` line into `warn`.
 *
 * @example
 * jobLine("docs", at, { job: "rollup", ok: true, durationMs: 120, rowsWritten: 8, rowsDeleted: null, releasesMarked: 0, anomalies: { saved: 1 } });
 */
export function jobLine(
  project: ProjectID,
  at: Date,
  run: {
    job: string;
    ok: boolean;
    durationMs: number;
    rowsWritten: Nullable<number>;
    rowsDeleted: Nullable<number>;
    releasesMarked: Nullable<number>;
    anomalies?: AnomalyOutcome;
  },
): NewLogLine {
  const data: LogData = {
    code: jobCode,
    job: run.job,
    status: run.ok ? "ok" : "failed",
    durationMs: run.durationMs,
    rowsWritten: run.rowsWritten,
    rowsDeleted: run.rowsDeleted,
    releasesMarked: run.releasesMarked,
  };
  if (run.anomalies && "saved" in run.anomalies) data.anomalies = run.anomalies.saved;
  if (run.anomalies && "failed" in run.anomalies) {
    data.anomalyError = scrubbed(run.anomalies.failed).slice(0, 255);
  }
  const failedCheck = run.anomalies !== undefined && "failed" in run.anomalies;
  return {
    project,
    ts: at,
    level: run.ok ? (failedCheck ? "warn" : "ok") : "error",
    kind: "jobs",
    source: "cron",
    message: `${jobCode} ${run.job} ${run.ok ? "ok" : "failed"} in ${run.durationMs} ms${run.anomalies ? anomalyNote(run.anomalies) : ""}`,
    data,
    visitor: null,
    session: null,
  };
}
