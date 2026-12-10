import { describe, expect, test } from "bun:test";

import { returnPath, signInHref } from "../src/modules/session/return-path";

describe("returnPath", () => {
  test("keeps a path inside the dashboard", () => {
    expect(returnPath("/admin/tokens")).toBe("/admin/tokens");
    expect(returnPath("/admin/projects/example.com")).toBe("/admin/projects/example.com");
  });

  test("drops anything that could leave the dashboard", () => {
    expect(returnPath("https://example.com")).toBe("");
    expect(returnPath("//example.com")).toBe("");
    expect(returnPath("/\\example.com")).toBe("");
    expect(returnPath("admin")).toBe("");
    expect(returnPath(undefined)).toBe("");
    expect(returnPath(["/a", "/b"])).toBe("");
  });
});

describe("signInHref", () => {
  test("carries the current view as next", () => {
    expect(signInHref("/projects/skriuw/visitors", "?period=7d")).toBe(
      "/sign-in?next=%2Fprojects%2Fskriuw%2Fvisitors%3Fperiod%3D7d",
    );
    expect(signInHref("/projects/skriuw", "period=7d")).toBe(
      "/sign-in?next=%2Fprojects%2Fskriuw%3Fperiod%3D7d",
    );
  });

  test("links home and the sign-in page itself to plain sign-in", () => {
    expect(signInHref("/", "")).toBe("/sign-in");
    expect(signInHref("/sign-in", "?next=%2Fadmin")).toBe("/sign-in");
    expect(signInHref("//example.com", "")).toBe("/sign-in");
  });
});
