import { describe, expect, test } from "bun:test";

import { externalAlert, renderDiscord, renderMail } from "../src/alerts";
import type { DeliveryBatch } from "../src/ports";

const now = new Date("2026-12-16T10:00:00.000Z");

function batchOf(url: string | null): DeliveryBatch {
  const event = externalAlert(
    "skriuw.com",
    {
      source: "shiplog",
      kind: "certificate.expiring",
      severity: "warning",
      title: "Certificate for skriuw.com expires in 6 days",
      key: "certificate.expiring:skriuw.com:2026-12-16",
      url,
    },
    now,
  );
  return {
    target: {
      id: "tgt_1",
      projectId: "skriuw.com",
      name: "ops",
      channel: "discord",
      on: ["external"],
      enabled: true,
      settings: { url: "https://discord.com/api/webhooks/1/a" },
      secret: null,
      failure: null,
      createdAt: now,
      updatedAt: now,
    },
    deliveries: [
      {
        id: "dlv_1",
        targetId: "tgt_1",
        target: "ops",
        channel: "discord",
        event,
        subject: "shiplog:certificate.expiring:skriuw.com:2026-12-16",
        status: "pending",
        attempts: 0,
        nextAttemptAt: now,
        lastError: null,
        sentAt: null,
        createdAt: now,
      },
    ],
  };
}

describe("external alerts", () => {
  test("default detail, url and time, and tag by severity", () => {
    const event = batchOf(null).deliveries[0]?.event;
    expect(event).toEqual({
      name: "external",
      project: "skriuw.com",
      alert: {
        source: "shiplog",
        kind: "certificate.expiring",
        severity: "warning",
        title: "Certificate for skriuw.com expires in 6 days",
        detail: null,
        url: null,
        key: "certificate.expiring:skriuw.com:2026-12-16",
        occurredAt: "2026-12-16T10:00:00.000Z",
      },
    });
  });

  test("render without a link when the alert has none", () => {
    const mail = renderMail(batchOf(null));
    expect(mail.text).toContain("WARNING");
    expect(mail.text).toContain("shiplog · certificate.expiring");
    expect(mail.html).not.toContain('href=""');
    const [embed] = renderDiscord(batchOf(null)).embeds;
    expect(embed).not.toHaveProperty("url");
  });

  test("render the link when the alert has one", () => {
    const url = "https://shiplog.example.test/hosts/skriuw.com";
    expect(renderMail(batchOf(url)).html).toContain(`href="${url}"`);
    expect(renderDiscord(batchOf(url)).embeds[0]?.url).toBe(url);
  });
});
