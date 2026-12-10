import type { ClientError, ClientErrorCode } from "@spoar/client";

export type FailureAction = "retry" | "sign-in" | "none";

export type FailureTone = "error" | "access";

export type FailureCopy = {
  title: string;
  detail: string;
  action: FailureAction;
  tone: FailureTone;
};

type Reason = { detail: string; action: FailureAction; tone: FailureTone; transient: boolean };

const reasons = {
  NETWORK: {
    detail: "The API didn't answer. Check your connection, then try again.",
    action: "retry",
    tone: "error",
    transient: true,
  },
  TIMEOUT: {
    detail: "The API took too long to answer.",
    action: "retry",
    tone: "error",
    transient: true,
  },
  RATE_LIMITED: {
    detail: "Too many requests in a short time. Wait a minute, then try again.",
    action: "retry",
    tone: "error",
    transient: true,
  },
  INTERNAL: {
    detail: "The API ran into an error. If it keeps happening, look up the request ID in its logs.",
    action: "retry",
    tone: "error",
    transient: true,
  },
  UNAVAILABLE: {
    detail: "The API is up but can't serve this right now.",
    action: "retry",
    tone: "error",
    transient: true,
  },
  BAD_RESPONSE: {
    detail: "The API sent an answer the dashboard can't read.",
    action: "retry",
    tone: "error",
    transient: false,
  },
  ABORTED: {
    detail: "The request was cancelled before it finished.",
    action: "retry",
    tone: "error",
    transient: false,
  },
  UNAUTHORIZED: {
    detail: "This data is only shown to members of the project.",
    action: "sign-in",
    tone: "access",
    transient: false,
  },
  AUTH_REQUIRED: {
    detail: "This data is only shown to members of the project.",
    action: "sign-in",
    tone: "access",
    transient: false,
  },
  FORBIDDEN: {
    detail: "Ask the project owner for a role that includes it.",
    action: "none",
    tone: "access",
    transient: false,
  },
  NOT_FOUND: {
    detail: "It may have been deleted, or the project is private.",
    action: "none",
    tone: "access",
    transient: false,
  },
  VALIDATION_FAILED: {
    detail: "The API didn't accept the filters or time range of this view.",
    action: "none",
    tone: "error",
    transient: false,
  },
  CONFLICT: {
    detail: "Something with the same name already exists.",
    action: "none",
    tone: "error",
    transient: false,
  },
  PAYLOAD_TOO_LARGE: {
    detail: "The request was larger than the API accepts.",
    action: "none",
    tone: "error",
    transient: false,
  },
  FORBIDDEN_ORIGIN: {
    detail: "The API refused requests from this site.",
    action: "none",
    tone: "error",
    transient: false,
  },
  ORIGIN_NOT_ALLOWED: {
    detail: "The API refused requests from this site.",
    action: "none",
    tone: "error",
    transient: false,
  },
  WIDGET_REPORTS_DISABLED: {
    detail: "Client reports are switched off for this project.",
    action: "none",
    tone: "error",
    transient: false,
  },
  NO_TOKEN: {
    detail: "The dashboard has no API token configured.",
    action: "none",
    tone: "error",
    transient: false,
  },
  BAD_URL: {
    detail: "The dashboard's API address is not a valid URL.",
    action: "none",
    tone: "error",
    transient: false,
  },
} as const satisfies { [Code in ClientErrorCode]: Reason };

const spokenCodes = new Set<ClientErrorCode>(["VALIDATION_FAILED", "CONFLICT", "FORBIDDEN"]);

const maxRetries = 2;

const rateLimitWaitMs = 20_000;

function sentence(text: string) {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function titleFor(error: ClientError, what: string) {
  if (error.code === "UNAUTHORIZED" || error.code === "AUTH_REQUIRED")
    return `Sign in to see ${what}`;
  if (error.code === "FORBIDDEN") return `Your role can't see ${what}`;
  if (error.code === "NOT_FOUND") return `Couldn't find ${what}`;
  return `Couldn't load ${what}`;
}

/**
 * @name describeFailure
 * @description What a failed read shows: a title naming what is missing, one plain sentence on
 * why, the action that can fix it and whether it is an error or a question of access. The text
 * depends on the error code only, so the API's own message never reaches the reader unexplained.
 *
 * @example
 * describeFailure({ code: "TIMEOUT", message, status: null, details: null, requestId: null }, "countries");
 * // { title: "Couldn't load countries", detail: "The API took too long to answer.", action: "retry", tone: "error" }
 */
export function describeFailure(error: ClientError, what: string): FailureCopy {
  const reason = reasons[error.code];
  return {
    title: titleFor(error, what),
    detail: reason.detail,
    action: reason.action,
    tone: reason.tone,
  };
}

/**
 * @name failureMessage
 * @description One toast line for a failed change: what could not be done, then why. Codes whose
 * API message is written for people, such as a duplicate project id or a refused field, keep that
 * message; transport failures use the dashboard's own sentence.
 *
 * @example
 * notify.error(failureMessage(result.error, "save the settings"));
 * // "Couldn't save the settings. The API didn't answer. Check your connection, then try again."
 */
export function failureMessage(error: ClientError, action: string): string {
  const reason =
    spokenCodes.has(error.code) && error.message.trim() !== ""
      ? sentence(error.message)
      : reasons[error.code].detail;
  return `Couldn't ${action}. ${reason}`;
}

/**
 * @name isTransient
 * @description Whether trying the same request again may succeed: a network failure, a timeout,
 * a rate limit or an error on the API's side. A refusal, a bad request or a missing record never
 * changes on its own.
 *
 * @example
 * isTransient({ code: "UNAVAILABLE", message, status: 503, details: null, requestId: null }); // true
 */
export function isTransient(error: ClientError): boolean {
  return reasons[error.code].transient;
}

/**
 * @name shouldRetry
 * @description The read layer's retry rule, called with the failures so far from 0: up to two
 * more attempts for a transient failure, none for anything else.
 *
 * @example
 * new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } });
 */
export function shouldRetry(failures: number, error: ClientError): boolean {
  return failures < maxRetries && isTransient(error);
}

/**
 * @name retryDelay
 * @description How long the read layer waits before the next attempt, called with the failures
 * so far from 0: one and then three seconds, twenty seconds after a rate limit so the window can
 * pass, and three and then eight seconds after `NETWORK`, which is also how an edge rate limit
 * looks in a browser because its 429 carries no CORS headers.
 *
 * @example
 * retryDelay(1, error); // 3000
 */
export function retryDelay(attempt: number, error: ClientError): number {
  if (error.code === "RATE_LIMITED") return rateLimitWaitMs;
  if (error.code === "NETWORK") return attempt === 0 ? 3000 : 8000;
  return 1000 * 3 ** attempt;
}
