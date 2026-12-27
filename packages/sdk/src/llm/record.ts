import type { LlmGenerationProps } from "@spoar/contract";

import type { Props } from "../core/types";
import type { RequestContext, ServerAnalytics } from "../server/types";

export type CallOptions = {
  feature?: string;
  trace?: string;
  context?: RequestContext;
  now?: () => number;
};

export type CallResult = Partial<LlmGenerationProps> & { errorType?: string };

/**
 * @name startCall
 * @description Times one language model call and records it once as an `llm_generation` event:
 * `output` marks the first token, `answeredBy` the model that answered, `called` a tool, and
 * `finish` or `fail` sends it.
 *
 * @example
 * const call = startCall(analytics, "openai.chat", "gpt-6-luna", { feature: "chat" });
 */
export function startCall(
  analytics: Pick<ServerAnalytics, "track">,
  provider: string,
  requested: string,
  options: CallOptions,
) {
  const { feature, trace, context } = options;
  const now = options.now ?? (() => performance.now());
  const startedAt = now();
  const tools = new Set<string>();
  let model = requested;
  let firstTokenAt: number | null = null;
  let sent = false;

  function finish(result: CallResult) {
    if (sent) return;
    sent = true;
    const props = {
      provider,
      model,
      status: "ok",
      durationMs: Math.round(now() - startedAt),
      firstTokenMs: firstTokenAt === null ? undefined : Math.round(firstTokenAt - startedAt),
      tools: tools.size > 0 ? [...tools].join(",") : undefined,
      feature,
      trace,
      ...result,
    };
    const known: Props = {};
    for (const [key, value] of Object.entries(props)) if (value !== undefined) known[key] = value;
    void analytics.track("llm_generation", known, context);
  }

  return {
    finish,
    fail: (error: unknown) =>
      finish({ status: "error", errorType: error instanceof Error ? error.name : "Error" }),
    // A gateway id such as anthropic/claude-haiku-5-5 names its provider, which the answer drops.
    answeredBy: (id: string | undefined) => {
      if (id && !requested.includes("/")) model = id;
    },
    called: (tool: string) => tools.add(tool),
    output: () => {
      firstTokenAt ??= now();
    },
  };
}

export type LlmCall = ReturnType<typeof startCall>;

export type Reader<Chunk> = {
  chunk: (call: LlmCall, chunk: Chunk) => void;
  end: (call: LlmCall) => void;
};

type Iterable<Chunk> = { [Symbol.asyncIterator]: () => AsyncIterator<Chunk> };

async function* watched<Chunk>(source: AsyncIterator<Chunk>, call: LlmCall, read: Reader<Chunk>) {
  let done = false;
  try {
    for (let next = await source.next(); !next.done; next = await source.next()) {
      read.chunk(call, next.value);
      yield next.value;
    }
    done = true;
    read.end(call);
  } catch (error) {
    done = true;
    call.fail(error);
    throw error;
  } finally {
    // The reader stopped before the stream ended.
    if (!done) {
      call.finish({ status: "error", finishReason: "aborted" });
      await source.return?.();
    }
  }
}

/**
 * @name watchStream
 * @description Records a streamed call while the caller reads it: the same stream object is
 * handed on, and its iterator passes each chunk to `read`.
 *
 * @example
 * watchStream(stream, call, chunkReader);
 */
export function watchStream<Chunk>(stream: Iterable<Chunk>, call: LlmCall, read: Reader<Chunk>) {
  const iterate = stream[Symbol.asyncIterator].bind(stream);
  stream[Symbol.asyncIterator] = () => watched(iterate(), call, read);
}
