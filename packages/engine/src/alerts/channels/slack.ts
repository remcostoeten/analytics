import { postJson } from "@spoar/shared/http";
import type { Fetcher } from "@spoar/shared/http";
import { ok } from "@spoar/shared/result";

import { renderSlack } from "../render-slack";
import type { ChannelDriver, RetryPolicy } from "../types";
import { sendFailed } from "./failed";

export type SlackOptions = { retry?: Partial<RetryPolicy>; fetch?: Fetcher };

/**
 * @name slack
 * @description Enables the Slack channel: each batch is one message to the target's Slack
 * incoming webhook, rendered by `renderSlack`.
 *
 * @example
 * alerts({ channels: [slack({ retry: { maxAge: "1h" } })] });
 */
export function slack(options: SlackOptions = {}): ChannelDriver<"slack"> {
  return {
    name: "slack",
    retry: options.retry ?? {},
    ready: () => ok(null),
    describe: () => null,
    async send(batch) {
      const sent = await postJson(batch.target.settings.url, renderSlack(batch), {
        fetch: options.fetch,
      });
      // Slack answers a success with the plain text `ok`, which the JSON helper reports as `parse`.
      return sent.ok || sent.error.kind === "parse" ? ok(null) : sendFailed(sent.error);
    },
  };
}
