import type { AlertEvent, ChannelName } from "@spoar/contract";

import type { DeliveryBatch } from "../ports/alerts";
import { alertDetail, alertTag, alertTitle, alertUrl, newestFirst } from "./events";
import { alertSubject } from "./render-mail";

export type SlackMessage = {
  text: string;
  blocks: { type: "section"; text: { type: "mrkdwn"; text: string } }[];
};

const maxBlocks = 10;
const maxText = 3000;

// Slack reads `<`, `>` and `&` as markup.
function escaped(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function section(event: AlertEvent): SlackMessage["blocks"][number] {
  const url = alertUrl(event);
  const title = escaped(`${alertTag(event)}  ${alertTitle(event)}`);
  const linked = url === null ? `*${title}*` : `*<${url.replaceAll(">", "%3E")}|${title}>*`;
  const text = `${linked}\n${escaped(alertDetail(event))}`;
  return { type: "section", text: { type: "mrkdwn", text: text.slice(0, maxText) } };
}

/**
 * @name renderSlack
 * @description One Slack webhook message for a batch: the mail subject as its text and one
 * section per alert, newest first, up to 10, with a line for the rest.
 *
 * @example
 * await postJson(target.settings.url, renderSlack(batch));
 */
export function renderSlack<Name extends ChannelName>(batch: DeliveryBatch<Name>): SlackMessage {
  const events = newestFirst(batch.deliveries.map((delivery) => delivery.event));
  const shown = events.slice(0, maxBlocks);
  const rest = events.length - shown.length;
  const subject = escaped(alertSubject(batch));
  return {
    text: rest > 0 ? `${subject} (${rest} more not shown)` : subject,
    blocks: shown.map(section),
  };
}
