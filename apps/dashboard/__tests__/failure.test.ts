import { describe, expect, test } from "bun:test";
import type { ClientError, ClientErrorCode } from "@spoar/client";
import { errorCatalog, errorCodes } from "@spoar/contract";

import {
  describeFailure,
  failureMessage,
  isTransient,
  retryDelay,
  shouldRetry,
} from "../src/shared/api/failure";

function failure(code: ClientErrorCode, message = "raw API text"): ClientError {
  return { code, message, status: null, details: null, requestId: null };
}

describe("describeFailure", () => {
  test("names what is missing and never shows the API message", () => {
    const copy = describeFailure(failure("TIMEOUT"), "countries");
    expect(copy).toEqual({
      title: "Couldn't load countries",
      detail: "The API took too long to answer.",
      action: "retry",
      tone: "error",
    });
    expect(JSON.stringify(copy)).not.toContain("raw API text");
  });

  test("asks for sign-in on members-only data", () => {
    expect(describeFailure(failure("UNAUTHORIZED"), "visitors")).toMatchObject({
      title: "Sign in to see visitors",
      action: "sign-in",
      tone: "access",
    });
  });

  test("tells a viewer their role is the reason, without a retry", () => {
    expect(describeFailure(failure("FORBIDDEN"), "visitors")).toMatchObject({
      title: "Your role can't see visitors",
      action: "none",
      tone: "access",
    });
  });

  test("offers no retry for a request the API will refuse again", () => {
    expect(describeFailure(failure("VALIDATION_FAILED"), "events").action).toBe("none");
    expect(describeFailure(failure("NOT_FOUND"), "this visitor").title).toBe(
      "Couldn't find this visitor",
    );
  });
});

describe("failureMessage", () => {
  test("keeps the API message for refusals written for people", () => {
    expect(
      failureMessage(
        failure("CONFLICT", "A project with this id already exists"),
        "create the project",
      ),
    ).toBe("Couldn't create the project. A project with this id already exists.");
  });

  test("uses its own sentence for transport failures", () => {
    expect(
      failureMessage(
        failure("NETWORK", "POST /v2/projects failed: fetch failed"),
        "save the settings",
      ),
    ).toBe(
      "Couldn't save the settings. The API didn't answer. Check your connection, then try again.",
    );
  });

  test("falls back to its own sentence when the API message is empty", () => {
    expect(failureMessage(failure("FORBIDDEN", " "), "revoke ci")).toBe(
      "Couldn't revoke ci. Ask the project owner for a role that includes it.",
    );
  });
});

describe("retries", () => {
  test("agree with the contract on which API codes may pass on a second try", () => {
    for (const code of errorCodes) {
      expect([code, isTransient(failure(code))]).toEqual([code, errorCatalog[code].retryable]);
    }
  });

  test("retry a transient failure twice and nothing else", () => {
    expect([0, 1, 2].map((count) => shouldRetry(count, failure("NETWORK")))).toEqual([
      true,
      true,
      false,
    ]);
    expect(shouldRetry(0, failure("FORBIDDEN"))).toBe(false);
    expect(shouldRetry(0, failure("BAD_RESPONSE"))).toBe(false);
  });

  test("wait one, then three seconds, or longer after a rate limit", () => {
    expect([retryDelay(0, failure("TIMEOUT")), retryDelay(1, failure("TIMEOUT"))]).toEqual([
      1000, 3000,
    ]);
    expect(retryDelay(0, failure("RATE_LIMITED"))).toBe(20_000);
  });

  test("wait three, then eight seconds when the API is unreachable", () => {
    expect([retryDelay(0, failure("NETWORK")), retryDelay(1, failure("NETWORK"))]).toEqual([
      3000, 8000,
    ]);
  });
});
