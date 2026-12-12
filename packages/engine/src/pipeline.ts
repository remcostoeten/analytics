import type { IngestResult, RejectedEvent } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { authorize } from "./authorize";
import type { Authorized } from "./authorize";
import { dedupeBatch } from "./dedupe";
import type { Registry, Settings, Stage, StageContext, StageResult } from "./define";
import { createDraft } from "./draft";
import type { EventDraft, IngestRequest } from "./draft";
import { engineError } from "./errors";
import type { EngineError } from "./errors";
import {
  batchLines,
  originRefusedLine,
  rateLimitedLine,
  rawEvent,
  rejectedLine,
  verdictLines,
} from "./logs/lines";
import type { NewLogLine, Ports } from "./ports";
import { admitGeneration } from "./llm/admit";
import { parseEvent } from "./stages/parse";
import { clientIp } from "./utilities/client-ip";
import { hashIp } from "./utilities/ip-hash";

export type Engine = {
  ingest: (request: IngestRequest) => Promise<Result<IngestResult, EngineError>>;
  rescore: (drafts: EventDraft[]) => Promise<StageResult[]>;
};

function describe(error: unknown) {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}

async function runStage(
  stage: Stage,
  draft: EventDraft,
  context: StageContext,
): Promise<StageResult> {
  try {
    return await stage.run(draft, context);
  } catch (error) {
    context.ports.logger.error("stage threw", {
      stage: stage.name,
      index: draft.index,
      project: draft.projectId,
      stack: describe(error),
    });
    return err(engineError("INTERNAL", "Internal error"));
  }
}

async function runStages(stages: Stage[], draft: EventDraft, context: StageContext) {
  let current: StageResult = ok(draft);
  for (const stage of stages) {
    if (!current.ok) return current;
    current = await runStage(stage, current.value, context);
  }
  return current;
}

function rejection(index: number, error: EngineError): RejectedEvent {
  return { index, code: error.code, message: error.message };
}

/**
 * @name createEngine
 * @description Builds the ingest engine from its ports, registries and settings. `ingest`
 * authorizes the batch, rate-limits untrusted callers per IP hash, parses each event, runs it
 * through the stages in order, drops repeated ids, stores the batch in one insert and upserts
 * sessions and visitors. The first failing stage rejects that event by index; a throwing stage
 * becomes `INTERNAL` with its stack logged. With a `logs` port, each batch writes its decisions as
 * log lines: one batch line with the counts, one per rejected event, one for duplicates, one per
 * stored event the bot score marks suspect or bot, and one per rate limited request. `rescore`
 * reruns only the stages marked `rescores`.
 *
 * @example
 * const engine = createEngine(ports, { stages: defaultStages, signals, enrichers: defaultEnrichers, dimensions }, settings);
 * const result = await engine.ingest(request);
 */
export function createEngine(ports: Ports, registry: Registry, settings: Settings): Engine {
  const context: StageContext = { ports, registry, settings };
  const rescoreStages = registry.stages.filter((stage) => stage.rescores);

  async function record(lines: NewLogLine[]) {
    if (!ports.logs || lines.length === 0) return;
    const written = await ports.logs.write(lines);
    if (!written.ok) {
      ports.logger.warn("log lines not written", {
        project: lines[0]?.project ?? null,
        message: written.error.message,
      });
    }
  }

  async function markUsed(access: Authorized, origin: Nullable<string>) {
    const marked = await ports.projects.markUsed(
      access.projectId,
      access.key,
      ports.clock.now(),
      origin,
    );
    if (!marked.ok) {
      ports.logger.warn("key usage not recorded", {
        project: access.projectId,
        message: marked.error.message,
      });
    }
  }

  async function logRefusedOrigin(project: ProjectID, origin: Nullable<string>) {
    const first = await ports.limiter.hit(`origin:${project}:${origin ?? "none"}`, 1, 60);
    if (first.allowed) await record([originRefusedLine(project, ports.clock.now(), origin)]);
  }

  async function admit(request: IngestRequest): Promise<Result<Authorized, EngineError>> {
    const { headers } = request.request;
    const origin = headers.get("origin");
    const access = await authorize(
      ports.projects,
      ports.hasher,
      request.credentials,
      origin,
      logRefusedOrigin,
    );
    if (!access.ok) return access;
    if (access.value.trusted) {
      await markUsed(access.value, origin);
      return access;
    }
    const caller = await hashIp(
      ports.hasher,
      settings.ipSecret,
      clientIp(headers),
      request.receivedAt,
    );
    const { limit, windowSeconds } = settings.rateLimit;
    const decision = await ports.limiter.hit(
      `ingest:${access.value.projectId}:${caller ?? "unknown"}`,
      limit,
      windowSeconds,
    );
    if (decision.allowed) {
      await markUsed(access.value, origin);
      return access;
    }
    await record([
      rateLimitedLine(access.value.projectId, ports.clock.now(), decision.retryAfterSeconds),
    ]);
    return err({
      ...engineError("RATE_LIMITED", "Too many requests"),
      details: { retryAfterSeconds: decision.retryAfterSeconds },
    });
  }

  async function storeSessions(drafts: EventDraft[]) {
    const sessions = await ports.store.upsertSessions(drafts);
    if (!sessions.ok) {
      ports.logger.error("session upsert failed", {
        project: drafts[0]?.projectId ?? null,
        message: sessions.error.message,
      });
    }
  }

  async function ingest(request: IngestRequest): Promise<Result<IngestResult, EngineError>> {
    const access = await admit(request);
    if (!access.ok) return access;
    const batch = { ...access.value, ...request };
    const results = await Promise.all(
      request.events.map(async (raw, index) => {
        const parsed = parseEvent(raw, index);
        if (!parsed.ok) return parsed;
        const admitted = admitGeneration(parsed.value, index, access.value);
        if (!admitted.ok) return admitted;
        return runStages(registry.stages, createDraft(batch, admitted.value, index), context);
      }),
    );
    const accepted: EventDraft[] = [];
    const rejected: RejectedEvent[] = [];
    for (const [index, result] of results.entries()) {
      if (result.ok) accepted.push(result.value);
      else rejected.push(rejection(index, result.error));
    }
    const { unique, repeated } = dedupeBatch(accepted);
    const at = ports.clock.now();
    const project = access.value.projectId;
    const rejectedLines = rejected.map((entry) =>
      rejectedLine(project, at, entry, rawEvent(request.events[entry.index])),
    );
    if (unique.length === 0) {
      await record([
        ...batchLines(project, at, {
          accepted: 0,
          duplicates: repeated,
          rejected: rejected.length,
        }),
        ...rejectedLines,
      ]);
      return ok({ accepted: 0, duplicates: repeated, rejected });
    }
    const stored = await ports.store.insertEvents(unique);
    if (!stored.ok) return stored;
    const inserted = new Set(stored.value.inserted);
    const fresh = unique.filter((draft) => inserted.has(draft.event.id));
    if (fresh.length > 0) await storeSessions(fresh);
    const result = {
      accepted: stored.value.inserted.length,
      duplicates: stored.value.duplicates.length + repeated,
      rejected,
    };
    await record([
      ...batchLines(project, at, {
        accepted: result.accepted,
        duplicates: result.duplicates,
        rejected: rejected.length,
      }),
      ...rejectedLines,
      ...verdictLines(fresh, at),
    ]);
    return ok(result);
  }

  async function rescore(drafts: EventDraft[]) {
    return Promise.all(drafts.map((draft) => runStages(rescoreStages, draft, context)));
  }

  return { ingest, rescore };
}
