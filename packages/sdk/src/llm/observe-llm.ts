import type { LlmGenerationProps } from "@spoar/contract";
import type { LanguageModelMiddleware } from "ai";

import type { Props } from "../core/types";
import type { RequestContext, ServerAnalytics } from "../server/types";

type WrapStream = NonNullable<LanguageModelMiddleware["wrapStream"]>;
type Model = Parameters<WrapStream>[0]["model"];
type StreamResult = Awaited<ReturnType<WrapStream>>;
type Part = StreamResult["stream"] extends ReadableStream<infer Item> ? Item : never;
type Finish = Pick<Extract<Part, { type: "finish" }>, "usage" | "finishReason">;

export type LlmObserverOptions = {
  feature?: string;
  trace?: string;
  context?: RequestContext;
  now?: () => number;
};

const firstOutput = new Set<Part["type"]>([
  "text-delta",
  "reasoning-delta",
  "tool-input-delta",
  "tool-call",
]);

function usageProps({ usage, finishReason }: Finish) {
  return {
    finishReason: finishReason.unified,
    inputTokens: usage.inputTokens.total,
    cachedTokens: usage.inputTokens.cacheRead,
    cacheWriteTokens: usage.inputTokens.cacheWrite,
    outputTokens: usage.outputTokens.total,
    reasoningTokens: usage.outputTokens.reasoning,
  };
}

function errorType(error: unknown) {
  return error instanceof Error ? error.name : "Error";
}

/**
 * @name observeLlm
 * @description AI SDK middleware that records every call of a model as one `llm_generation` event
 * through the server client: provider, model, tokens, duration, time to the first token, finish
 * reason, the names of the tools it called and whether it failed. Prompts, responses, tool
 * arguments, error messages and the provider key are never read or sent. It adds no waiting and
 * passes the model's result, stream and errors on unchanged. `context` takes the same request
 * details as `track`, so a call can belong to a visitor.
 *
 * @example
 * const model = wrapLanguageModel({
 *   model: anthropic("claude-haiku-5-5"),
 *   middleware: observeLlm(serverAnalytics, { feature: "summarize" }),
 * });
 */
export function observeLlm(
  analytics: Pick<ServerAnalytics, "track">,
  options: LlmObserverOptions = {},
): LanguageModelMiddleware {
  const { feature, trace, context } = options;
  const now = options.now ?? (() => performance.now());

  function observe(model: Model) {
    const startedAt = now();
    const tools = new Set<string>();
    let modelId = model.modelId;
    let firstTokenAt: number | null = null;
    let sent = false;

    function finish(result: Partial<LlmGenerationProps> & { errorType?: string }) {
      if (sent) return;
      sent = true;
      const props = {
        provider: model.provider,
        model: modelId,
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
      fail: (error: unknown) => finish({ status: "error", errorType: errorType(error) }),
      // A gateway id such as anthropic/claude-haiku-5-5 names its provider, which the answer drops.
      answeredBy: (id: string | undefined) => {
        if (id && !model.modelId.includes("/")) modelId = id;
      },
      called: (tool: string) => tools.add(tool),
      output: () => {
        firstTokenAt ??= now();
      },
    };
  }

  return {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate, model }) => {
      const call = observe(model);
      try {
        const result = await doGenerate();
        call.answeredBy(result.response?.modelId);
        for (const part of result.content)
          if (part.type === "tool-call") call.called(part.toolName);
        call.finish(usageProps(result));
        return result;
      } catch (error) {
        call.fail(error);
        throw error;
      }
    },
    wrapStream: async ({ doStream, model }) => {
      const call = observe(model);
      let usage: Finish | null = null;
      let failure: unknown = null;

      function settle() {
        if (failure !== null) call.fail(failure);
        else if (usage) call.finish(usageProps(usage));
        else call.finish({ status: "error", finishReason: "interrupted" });
      }

      try {
        const result = await doStream();
        const reader = result.stream.getReader();
        const stream = new ReadableStream<Part>({
          pull: async (controller) => {
            try {
              const { done, value } = await reader.read();
              if (done) {
                settle();
                controller.close();
                return;
              }
              if (firstOutput.has(value.type)) call.output();
              if (value.type === "response-metadata") call.answeredBy(value.modelId);
              if (value.type === "tool-call") call.called(value.toolName);
              if (value.type === "error") failure = value.error ?? "error";
              if (value.type === "finish") usage = value;
              controller.enqueue(value);
            } catch (error) {
              call.fail(error);
              controller.error(error);
            }
          },
          cancel: async (reason) => {
            if (usage) settle();
            else call.finish({ status: "error", finishReason: "aborted" });
            await reader.cancel(reason);
          },
        });
        return { ...result, stream };
      } catch (error) {
        call.fail(error);
        throw error;
      }
    },
  };
}
