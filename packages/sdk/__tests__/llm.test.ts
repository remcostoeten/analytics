import { describe, expect, test } from "bun:test";
import { generateText, wrapLanguageModel } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";

import { observeLlm } from "../src/llm";
import { createServerAnalytics } from "../src/server";

type Sent = { name: string; visitor: string; props: { [key: string]: unknown } };

const usage = {
  inputTokens: { total: 120, noCache: 100, cacheRead: 20, cacheWrite: undefined },
  outputTokens: { total: 30, text: 30, reasoning: undefined },
};
const stop = { unified: "stop" as const, raw: "end_turn" };

function recorder() {
  const sent: Sent[] = [];
  const analytics = createServerAnalytics({
    project: "docs",
    secret: "sk_test",
    endpoint: "https://api.example.test",
    fetch: async (_url, init) => {
      const { events } = (await new Response(init.body).json()) as { events: Sent[] };
      sent.push(...events);
      return Response.json({ accepted: events.length, duplicates: 0, rejected: [] });
    },
  });
  return { sent, analytics };
}

function clock() {
  let time = 0;
  return () => (time += 100);
}

describe("observeLlm", () => {
  test("records a call without its prompt or answer", async () => {
    const { sent, analytics } = recorder();
    const model = wrapLanguageModel({
      model: new MockLanguageModelV4({
        provider: "anthropic.messages",
        modelId: "claude-haiku-5-5",
        doGenerate: {
          content: [{ type: "text", text: "the private answer" }],
          finishReason: stop,
          usage,
          response: { modelId: "claude-haiku-5-5-20260901" },
          warnings: [],
        },
      }),
      middleware: observeLlm(analytics, {
        feature: "summarize",
        context: { visitor: "v1" },
        now: clock(),
      }),
    });
    const { text } = await generateText({ model, prompt: "the private prompt" });
    await analytics.flush();
    expect(text).toBe("the private answer");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ name: "llm_generation", visitor: "v1" });
    expect(sent[0]?.props).toEqual({
      provider: "anthropic.messages",
      model: "claude-haiku-5-5-20260901",
      status: "ok",
      durationMs: 100,
      feature: "summarize",
      finishReason: "stop",
      inputTokens: 120,
      cachedTokens: 20,
      outputTokens: 30,
    });
    expect(JSON.stringify(sent)).not.toContain("private");
  });

  test("records a stream once, with its first token and tools", async () => {
    const { sent, analytics } = recorder();
    const { wrapStream } = observeLlm(analytics, { now: clock() });
    const model = new MockLanguageModelV4({
      modelId: "openai/gpt-4o",
      doStream: {
        stream: convertArrayToReadableStream([
          { type: "stream-start" as const, warnings: [] },
          { type: "response-metadata" as const, modelId: "gpt-4o-2024-08-06" },
          { type: "text-start" as const, id: "1" },
          { type: "text-delta" as const, id: "1", delta: "Hello" },
          { type: "text-end" as const, id: "1" },
          {
            type: "tool-call" as const,
            toolCallId: "c1",
            toolName: "search",
            input: '{"q":"private"}',
          },
          { type: "finish" as const, finishReason: stop, usage },
        ]),
      },
    });
    const params = { prompt: [] };
    const result = await wrapStream?.({
      model,
      params,
      doStream: () => model.doStream(params),
      doGenerate: () => model.doGenerate(params),
    });
    const parts = result ? await Array.fromAsync(result.stream) : [];
    await analytics.flush();
    expect(parts).toHaveLength(7);
    expect(JSON.stringify(sent)).not.toContain("private");
    expect(sent.map((event) => event.props)).toEqual([
      expect.objectContaining({
        model: "openai/gpt-4o",
        status: "ok",
        firstTokenMs: 100,
        durationMs: 200,
        outputTokens: 30,
        tools: "search",
      }),
    ]);
  });

  test("records a failure by its type and passes the error on", async () => {
    const { sent, analytics } = recorder();
    const broken = new TypeError("secret detail");
    const model = wrapLanguageModel({
      model: new MockLanguageModelV4({
        doGenerate: async () => {
          throw broken;
        },
      }),
      middleware: observeLlm(analytics),
    });
    const failure = await generateText({ model, prompt: "hi", maxRetries: 0 }).catch(
      (error: unknown) => error,
    );
    await analytics.flush();
    expect(failure).toBe(broken);
    expect(sent[0]?.props).toMatchObject({ status: "error", errorType: "TypeError" });
    expect(JSON.stringify(sent)).not.toContain("secret detail");
  });

  test("records an aborted stream", async () => {
    const { sent, analytics } = recorder();
    const { wrapStream } = observeLlm(analytics);
    const model = new MockLanguageModelV4({
      doStream: {
        stream: convertArrayToReadableStream([
          { type: "text-start" as const, id: "1" },
          { type: "text-delta" as const, id: "1", delta: "a" },
        ]),
      },
    });
    const params = { prompt: [] };
    const result = await wrapStream?.({
      model,
      params,
      doStream: () => model.doStream(params),
      doGenerate: () => model.doGenerate(params),
    });
    await result?.stream.cancel();
    await analytics.flush();
    expect(sent[0]?.props).toMatchObject({ status: "error", finishReason: "aborted" });
  });

  test("takes a client with typed events", () => {
    type Events = { signup: { plan: string } };
    const typed = createServerAnalytics<Events>({ project: "docs" });
    expect(observeLlm(typed).specificationVersion).toBe("v4");
  });
});
