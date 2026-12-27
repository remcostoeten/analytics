import type { ServerAnalytics } from "../server/types";
import { patchCreate } from "./patch";
import type { Creator, Shape } from "./patch";
import type { CallOptions, LlmCall } from "./record";

type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

type Block = { type: string; name?: string };

type Message = {
  model?: string;
  stop_reason?: string | null;
  content?: Block[];
  usage?: Usage;
};

type MessageEvent = {
  type: string;
  message?: Message;
  content_block?: Block;
  delta?: { stop_reason?: string | null };
  usage?: Usage;
};

export type AnthropicClient = { messages: Creator };

const finishReasons = new Map([
  ["end_turn", "stop"],
  ["stop_sequence", "stop"],
  ["max_tokens", "length"],
  ["tool_use", "tool-calls"],
  ["refusal", "content-filter"],
]);

function props(usage: Usage | undefined, reason: string | null | undefined) {
  const cached = usage?.cache_read_input_tokens ?? undefined;
  const written = usage?.cache_creation_input_tokens ?? undefined;
  const fresh = usage?.input_tokens ?? undefined;
  return {
    finishReason: reason ? (finishReasons.get(reason) ?? reason) : undefined,
    // Anthropic counts cached and newly cached tokens apart from the input.
    inputTokens: fresh === undefined ? undefined : fresh + (cached ?? 0) + (written ?? 0),
    cachedTokens: cached,
    cacheWriteTokens: written,
    outputTokens: usage?.output_tokens ?? undefined,
  };
}

function called(call: LlmCall, block: Block | undefined) {
  if (block?.type === "tool_use" && block.name) call.called(block.name);
}

const messages: Shape<Message, MessageEvent> = {
  provider: "anthropic.messages",
  response: (call, message) => {
    call.answeredBy(message.model);
    for (const block of message.content ?? []) called(call, block);
    call.finish(props(message.usage, message.stop_reason));
  },
  stream: () => {
    let usage: Usage | undefined;
    let reason: string | null | undefined;
    return {
      chunk: (call, event) => {
        if (event.type === "content_block_delta") call.output();
        called(call, event.content_block);
        if (event.message) call.answeredBy(event.message.model);
        const next = event.message?.usage ?? event.usage;
        if (next) usage = { ...usage, ...next };
        reason = event.delta?.stop_reason ?? reason;
      },
      end: (call) => call.finish(props(usage, reason)),
    };
  },
};

/**
 * @name observeAnthropic
 * @description Records every `messages.create` of an `@anthropic-ai/sdk` client as one
 * `llm_generation` event, streamed calls once the caller has read them. Prompts, answers, tool
 * inputs and the provider key are never read or sent. The client is returned with that method
 * wrapped.
 *
 * @example
 * const anthropic = observeAnthropic(new Anthropic(), analytics, { feature: "chat" });
 */
export function observeAnthropic<Client extends AnthropicClient>(
  client: Client,
  analytics: Pick<ServerAnalytics, "track">,
  options: CallOptions = {},
): Client {
  patchCreate(client.messages, analytics, messages, options);
  return client;
}
