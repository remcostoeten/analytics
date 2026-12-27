import type { ServerAnalytics } from "../server/types";
import { startCall, watchStream } from "./record";
import type { CallOptions, LlmCall, Reader } from "./record";

type Body = { model: string };

// Method syntax, so a client's narrower parameter types still match.
export type Creator = {
  create(body: Body, ...rest: never[]): PromiseLike<object>;
};

export type Shape<Response, Chunk> = {
  provider: string;
  response: (call: LlmCall, response: Response) => void;
  stream: () => Reader<Chunk>;
};

const patched = new WeakSet<Creator>();

/**
 * @name patchCreate
 * @description Records every call of a resource's `create`, once per resource. The caller gets the
 * client's own promise back, so helpers such as `withResponse` keep working.
 *
 * @example
 * patchCreate(client.messages, analytics, anthropicMessages, { feature: "chat" });
 */
export function patchCreate<Response extends object, Chunk>(
  resource: Creator,
  analytics: Pick<ServerAnalytics, "track">,
  shape: Shape<Response, Chunk>,
  options: CallOptions,
) {
  if (patched.has(resource)) return;
  patched.add(resource);
  const create = resource.create.bind(resource);
  resource.create = (body, ...rest) => {
    const call = startCall(analytics, shape.provider, body.model, options);
    const pending = create(body, ...rest);
    void pending.then((answer) => {
      // The client answers a stream with an async iterable and anything else with the response.
      if (Symbol.asyncIterator in answer) {
        watchStream(answer as AsyncIterable<Chunk>, call, shape.stream());
      } else shape.response(call, answer as Response);
    }, call.fail);
    return pending;
  };
}
