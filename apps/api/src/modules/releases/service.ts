import type {
  AnnotationResponse,
  MarkRelease,
  Release,
  ReleaseComparison,
  ReleaseList,
  ReleaseMetric,
} from "@spoar/contract";
import { experienceScore, markRelease, metricScore } from "@spoar/engine";
import type {
  AnnotationStore,
  EngineError,
  ReleaseFacts,
  ReleaseScope,
  ReleaseStore,
  VitalName,
} from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { annotationShape } from "../annotations/service";
import { nextCursor, readPage, readRange } from "../reads/params";
import type { Range } from "../reads/params";
import { minSamples } from "../speed/service";

export type ReleasesScoped = { scope: ReleaseScope; range: Range };

type Reply<Value> = Promise<Result<Value, EngineError>>;

type VitalValues = { [Name in VitalName]: number | null };

const defaultPeriod = "90d";

function round(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function vitalDigits(metric: VitalName) {
  return metric === "cls" ? 3 : 0;
}

function iso(range: Range) {
  return { from: range.from.toISOString(), to: range.to.toISOString() };
}

function errorRate(facts: ReleaseFacts) {
  return facts.pageviews > 0 ? round((facts.errors / facts.pageviews) * 1000, 2) : null;
}

function samplesOf(facts: ReleaseFacts, metric: VitalName) {
  return facts.vitals.find((vital) => vital.metric === metric)?.samples ?? 0;
}

function valueOf(facts: ReleaseFacts, metric: VitalName) {
  const vital = facts.vitals.find((found) => found.metric === metric);
  return vital ? round(vital.value, vitalDigits(metric)) : null;
}

function scoreOf(values: VitalValues) {
  function scored(metric: VitalName) {
    const value = values[metric];
    return value === null ? null : metricScore(metric, value);
  }
  return experienceScore({
    lcp: scored("lcp"),
    inp: scored("inp"),
    cls: scored("cls"),
    fcp: scored("fcp"),
  });
}

function shownValues(facts: ReleaseFacts, shown: (metric: VitalName) => boolean): VitalValues {
  return {
    lcp: shown("lcp") ? valueOf(facts, "lcp") : null,
    inp: shown("inp") ? valueOf(facts, "inp") : null,
    cls: shown("cls") ? valueOf(facts, "cls") : null,
    fcp: shown("fcp") ? valueOf(facts, "fcp") : null,
    ttfb: shown("ttfb") ? valueOf(facts, "ttfb") : null,
  };
}

function releaseRow(facts: ReleaseFacts): Release {
  const values = shownValues(facts, (metric) => samplesOf(facts, metric) >= minSamples);
  function vital(metric: VitalName) {
    return { value: values[metric], samples: samplesOf(facts, metric) };
  }
  return {
    name: facts.name,
    firstSeen: facts.firstSeen.toISOString(),
    lastSeen: facts.lastSeen.toISOString(),
    visitors: facts.visitors,
    sessions: facts.sessions,
    pageviews: facts.pageviews,
    errors: facts.errors,
    errorRate: errorRate(facts),
    newIssues: facts.newIssues,
    score: scoreOf(values),
    vitals: {
      lcp: vital("lcp"),
      inp: vital("inp"),
      cls: vital("cls"),
      fcp: vital("fcp"),
      ttfb: vital("ttfb"),
    },
  };
}

function compared(base: number | null, head: number | null, digits = 0): ReleaseMetric {
  if (base === null || head === null) return { base, head, delta: null, deltaPercent: null };
  return {
    base,
    head,
    delta: round(head - base, digits),
    deltaPercent: base === 0 ? null : round(((head - base) / base) * 100, 1),
  };
}

/**
 * @name readReleasesScope
 * @description The range a release read covers: `from` and `to`, or the `period`, which
 * defaults to `90d` here. Releases count human production traffic only.
 *
 * @example
 * readReleasesScope(params, "docs", new Date());
 */
export function readReleasesScope(
  params: URLSearchParams,
  projectId: string,
  now: Date,
): Result<ReleasesScoped, EngineError> {
  const ranged = new URLSearchParams(params);
  if (!ranged.has("period") && !ranged.has("from") && !ranged.has("to")) {
    ranged.set("period", defaultPeriod);
  }
  const range = readRange(ranged, now);
  if (!range.ok) return range;
  return ok({ scope: { projectIds: [projectId], ...range.value }, range: range.value });
}

/**
 * @name releaseList
 * @description The releases seen in the range, newest `firstSeen` first and paged, each with its
 * traffic, errors per 1,000 pageviews, new issues, the p75 per vital and the Real Experience
 * Score; vitals under 20 samples are null and left out of the score.
 *
 * @example
 * await releaseList(store, scoped, params);
 */
export async function releaseList(
  store: ReleaseStore,
  scoped: ReleasesScoped,
  params: URLSearchParams,
): Reply<ReleaseList> {
  const page = readPage(params);
  if (!page.ok) return page;
  const found = await store.list(scoped.scope, page.value);
  if (!found.ok) return found;
  return ok({
    data: found.value.rows.map(releaseRow),
    nextCursor: nextCursor(page.value.offset, found.value.rows.length, found.value.total),
    range: iso(scoped.range),
  });
}

/**
 * @name releaseComparison
 * @description Two releases side by side: `head` (default the newest) against `base` (default
 * the release first seen just before `head`), every metric as `base`, `head`, `delta` and
 * `deltaPercent`. A vital under 20 samples on either side is null on both, and the scores are
 * built from the remaining vitals. An unknown release is `NOT_FOUND`.
 *
 * @example
 * await releaseComparison(store, scoped, params);
 */
export async function releaseComparison(
  store: ReleaseStore,
  scoped: ReleasesScoped,
  params: URLSearchParams,
): Reply<ReleaseComparison> {
  const found = await store.compare(scoped.scope, params.get("base"), params.get("head"));
  if (!found.ok) return found;
  const { base, head } = found.value;
  function comparable(metric: VitalName) {
    return samplesOf(base, metric) >= minSamples && samplesOf(head, metric) >= minSamples;
  }
  const baseValues = shownValues(base, comparable);
  const headValues = shownValues(head, comparable);
  function vital(metric: VitalName) {
    return {
      ...compared(baseValues[metric], headValues[metric], vitalDigits(metric)),
      samples: { base: samplesOf(base, metric), head: samplesOf(head, metric) },
    };
  }
  function ref(facts: ReleaseFacts) {
    return {
      name: facts.name,
      firstSeen: facts.firstSeen.toISOString(),
      lastSeen: facts.lastSeen.toISOString(),
    };
  }
  return ok({
    data: {
      base: ref(base),
      head: ref(head),
      metrics: {
        visitors: compared(base.visitors, head.visitors),
        sessions: compared(base.sessions, head.sessions),
        pageviews: compared(base.pageviews, head.pageviews),
        errors: compared(base.errors, head.errors),
        errorRate: compared(errorRate(base), errorRate(head), 2),
        newIssues: compared(base.newIssues, head.newIssues),
        score: compared(scoreOf(baseValues), scoreOf(headValues)),
      },
      vitals: {
        lcp: vital("lcp"),
        inp: vital("inp"),
        cls: vital("cls"),
        fcp: vital("fcp"),
        ttfb: vital("ttfb"),
      },
    },
    range: iso(scoped.range),
  });
}

/**
 * @name markDeploy
 * @description The deploy hook: marks `release` with an automatic release annotation dated `date`
 * (now by default). `created` is false when a release annotation with that title already exists,
 * and the existing one is answered unchanged.
 *
 * @example
 * await markDeploy(store, "docs", { release: "v1.2.0" }, new Date());
 */
export async function markDeploy(
  store: AnnotationStore,
  project: ProjectID,
  body: MarkRelease,
  now: Date,
): Promise<Result<{ response: AnnotationResponse; created: boolean }, EngineError>> {
  const marked = await markRelease(store, project, {
    release: body.release.trim(),
    date: body.date === undefined ? now : new Date(body.date),
    url: body.url ?? null,
    note: body.note ?? null,
  });
  if (!marked.ok) return marked;
  return ok({
    response: { data: annotationShape(marked.value.annotation) },
    created: marked.value.created,
  });
}
