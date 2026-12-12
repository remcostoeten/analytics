// An email, six digits in a row, or a run of 8+ letters and digits holding at least one digit.
export const tokenLike = /@|%40|\d{6}|(^|[^a-z\d])(?=[a-z]*\d)[a-z\d]{8,}/i;

/**
 * @name redact
 * @description Replaces the path segments that look like an id, a token or an email address.
 *
 * @example
 * redact("/invite/a8f3k2m9x1"); // "/invite/:redacted"
 */
export function redact(path: string) {
  return path.replace(/[^/]+/g, (part) => (tokenLike.test(part) ? ":redacted" : part));
}
