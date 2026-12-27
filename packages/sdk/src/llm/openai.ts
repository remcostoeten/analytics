import type { ServerAnalytics } from "../server/types";
import { patchCreate } from "./patch";
import type { Creator, Shape } from "./patch";
import type { CallOptions, LlmCall } from "./record";

type ToolCall = { function?: { name?: string } };

type ChatUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  completion_tokens_details?: { reasoning_tokens?: number } | null;
};

type ChatAnswer = {
  model?: string;
  usage?: ChatUsage | null;
  choices?: {
    finish_reason?: string | null;
    message?: { tool_calls?: ToolCall[] | null };
    delta?: { content?: string | null; tool_calls?: ToolCall[] | null };
  }[];
};

type ResponsesAnswer = {
  model?: string;
  status?: string;
  output?: { type: string; name?: string }[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number } | null;
    output_tokens_details?: { reasoning_tokens?: number } | null;
  } | null;
};

type ResponsesEvent = { type: string; response?: ResponsesAnswer };

export type OpenAIClient = {
  chat?: { completions: Creator };
  responses?: Creator;
};

const finishReasons = new Map([
  ["tool_calls", "tool-calls"],
  ["function_call", "tool-calls"],
  ["content_filter", "content-filter"],
]);

function chatProps(usage: ChatUsage | null | undefined, reason: string | null | undefined) {
  return {
    finishReason: reason ? (finishReasons.get(reason) ?? reason) : undefined,
    inputTokens: usage?.prompt_tokens,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens,
    outputTokens: usage?.completion_tokens,
    reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens,
  };
}

function toolNames(call: LlmCall, tools: ToolCall[] | null | undefined) {
  for (const tool of tools ?? []) if (tool.function?.name) call.called(tool.function.name);
}

const chat: Shape<ChatAnswer, ChatAnswer> = {
  provider: "openai.chat",
  response: (call, answer) => {
    call.answeredBy(answer.model);
    toolNames(call, answer.choices?.[0]?.message?.tool_calls);
    call.finish(chatProps(answer.usage, answer.choices?.[0]?.finish_reason));
  },
  stream: () => {
    let usage: ChatUsage | null | undefined;
    let reason: string | null | undefined;
    return {
      chunk: (call, chunk) => {
        const choice = chunk.choices?.[0];
        if (choice?.delta?.content || choice?.delta?.tool_calls) call.output();
        call.answeredBy(chunk.model);
        toolNames(call, choice?.delta?.tool_calls);
        // Usage only arrives with `stream_options: { include_usage: true }`.
        usage = chunk.usage ?? usage;
        reason = choice?.finish_reason ?? reason;
      },
      end: (call) => call.finish(chatProps(usage, reason)),
    };
  },
};

function answered(call: LlmCall, answer: ResponsesAnswer) {
  call.answeredBy(answer.model);
  const tools = (answer.output ?? []).filter((item) => item.type === "function_call");
  for (const tool of tools) if (tool.name) call.called(tool.name);
  const failed = answer.status === "failed";
  call.finish({
    status: failed ? "error" : "ok",
    finishReason:
      tools.length > 0 ? "tool-calls" : answer.status === "completed" ? "stop" : answer.status,
    inputTokens: answer.usage?.input_tokens,
    cachedTokens: answer.usage?.input_tokens_details?.cached_tokens,
    outputTokens: answer.usage?.output_tokens,
    reasoningTokens: answer.usage?.output_tokens_details?.reasoning_tokens,
  });
}

const responses: Shape<ResponsesAnswer, ResponsesEvent> = {
  provider: "openai.responses",
  response: answered,
  stream: () => ({
    chunk: (call, event) => {
      if (event.type.endsWith(".delta")) call.output();
      const ended = ["response.completed", "response.failed", "response.incomplete"];
      if (event.response && ended.includes(event.type)) answered(call, event.response);
    },
    end: (call) => call.finish({ status: "error", finishReason: "interrupted" }),
  }),
};

/**
 * @name observeOpenAI
 * @description Records every `chat.completions.create` and `responses.create` of an `openai`
 * client as one `llm_generation` event, streamed calls once the caller has read them. Prompts,
 * answers, tool arguments and the provider key are never read or sent. The client is returned with
 * those methods wrapped.
 *
 * @example
 * const openai = observeOpenAI(new OpenAI(), analytics, { feature: "summarize" });
 */
export function observeOpenAI<Client extends OpenAIClient>(
  client: Client,
  analytics: Pick<ServerAnalytics, "track">,
  options: CallOptions = {},
): Client {
  if (client.chat) patchCreate(client.chat.completions, analytics, chat, options);
  if (client.responses) patchCreate(client.responses, analytics, responses, options);
  return client;
}
