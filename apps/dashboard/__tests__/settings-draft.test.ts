import { describe, expect, test } from "bun:test";
import type { Project } from "@spoar/contract";

import { changesOf, draftOf } from "../src/modules/admin/settings-draft";

const unused = { lastUsedAt: null, lastUsedOrigin: null };

const project: Project = {
  id: "example.com",
  name: "Example",
  domain: "example.com",
  visibility: "private",
  publicVisitorData: false,
  sqlEnabled: false,
  widgetReports: false,
  debugConsole: false,
  replayEnabled: false,
  llmEnabled: false,
  privacyPage: false,
  allowedOrigins: ["https://example.com"],
  retentionDays: 365,
  retentionEnabled: false,
  publicKey: "pk_live_a81d44e0",
  keyUsage: { public: unused, secret: unused },
  createdAt: "2026-01-11T09:30:00.000Z",
  updatedAt: "2026-08-02T12:00:00.000Z",
};

describe("changesOf", () => {
  test("sends nothing for an untouched draft", () => {
    expect(changesOf(project, draftOf(project))).toEqual({});
  });

  test("saves a changed domain as a bare host", () => {
    expect(changesOf(project, { ...draftOf(project), domain: "https://Example.org/" })).toEqual({
      domain: "example.org",
    });
  });

  test("saves the privacy page switch", () => {
    expect(changesOf(project, { ...draftOf(project), privacyPage: true })).toEqual({
      privacyPage: true,
    });
    const on = { ...project, privacyPage: true };
    expect(changesOf(on, { ...draftOf(on), privacyPage: false })).toEqual({ privacyPage: false });
  });
});
