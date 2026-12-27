import { describe, expect, test } from "bun:test";

import { observeAnthropic } from "../src/llm/anthropic";
import { observeOpenAI } from "../src/llm/openai";
import { createServerAnalytics } from "../src/server";
import type { WaitUntil } from "../src/server/types";

type Sent = { name: string; props: { [key: string]: unknown } };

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

async function* chunks<Chunk>(list: Chunk[]) {
  yield* list;
}

describe("observeOpenAI", () => {
  test("records a completion without its text", async () => {
    const { sent, analytics } = recorder();
    const answer = {
      model: "gpt-6-luna-2026",
      usage: { prompt_tokens: 100, completion_tokens: 20 },
      choices: [
        {
          finish_reason: "tool_calls",
          message: { content: "secret", tool_calls: [{ function: { name: "search" } }] },
        },
      ],
    };
    const completions = { create: async (_: { model: string }) => answer };
    const openai = observeOpenAI({ chat: { completions } }, analytics);

    expect(await openai.chat.completions.create({ model: "gpt-6-luna" })).toBe(answer);
    await analytics.flush();

    expect(sent).toHaveLength(1);
    expect(sent[0]?.props).toMatchObject({
      provider: "openai.chat",
      model: "gpt-6-luna-2026",
      finishReason: "tool-calls",
      inputTokens: 100,
      outputTokens: 20,
      tools: "search",
    });
    expect(JSON.stringify(sent)).not.toContain("secret");
  });

  test("records a failed call and passes its error on", async () => {
    const { sent, analytics } = recorder();
    const responses = {
      create: async (_: { model: string }): Promise<object> => {
        throw new TypeError("quota");
      },
    };
    const openai = observeOpenAI({ responses }, analytics);

    const pending = openai.responses.create({ model: "gpt-6-luna" });

    expect(await pending.catch((error: Error) => error.message)).toBe("quota");
    await analytics.flush();

    expect(sent[0]?.props).toMatchObject({ status: "error", errorType: "TypeError" });
  });
});

describe("observeAnthropic", () => {
  test("records a stream once it is read, counting cached input", async () => {
    const { sent, analytics } = recorder();
    const events = [
      {
        type: "message_start",
        message: {
          model: "claude-haiku-5-5",
          usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 },
        },
      },
      { type: "content_block_delta", delta: {} },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 25 } },
    ];
    const stream = chunks(events);
    const messages = { create: async (_: { model: string }) => stream };
    const sends: Parameters<WaitUntil>[0][] = [];
    const waitUntil: WaitUntil = (sending) => {
      sends.push(sending);
    };
    const anthropic = observeAnthropic({ messages }, analytics, { context: { waitUntil } });
    const read: unknown[] = [];

    for await (const event of await anthropic.messages.create({ model: "claude-haiku-5-5" })) {
      read.push(event);
    }
    await analytics.flush();

    expect(read).toEqual(events);
    await Promise.all(sends);
    expect(sent[0]?.props).toMatchObject({
      provider: "anthropic.messages",
      finishReason: "stop",
      inputTokens: 100,
      cachedTokens: 90,
      outputTokens: 25,
    });
  });
});

describe("server flush", () => {
  test("waits for a send already on its way", async () => {
    const { sent, analytics } = recorder();
    void analytics.track("signup", {});
    await Promise.resolve();
    await Promise.resolve();
    await analytics.flush();

    expect(sent.map((event) => event.name)).toEqual(["signup"]);
  });
});
