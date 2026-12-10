/**
 * @name returnPath
 * @description Reads the `next` query value of the sign-in page as a dashboard path to return to
 * after signing in. Anything that is not a plain path inside the dashboard, such as a full URL, a
 * protocol-relative `//host` or a backslash trick, reads as the dashboard home.
 *
 * @example
 * returnPath("/admin/tokens"); // "/admin/tokens"
 * returnPath("https://example.com"); // ""
 */
export function returnPath(value: string | string[] | undefined): string {
  if (typeof value !== "string") return "";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "";
  return value;
}

/**
 * @name signInHref
 * @description The sign-in link for the page in front of the reader, carrying the page's path and
 * query as `next`, so signing in returns to the same view. The home page and the sign-in page
 * itself link to plain `/sign-in`.
 *
 * @example
 * signInHref("/projects/skriuw/visitors", "?period=7d"); // "/sign-in?next=%2Fprojects%2Fskriuw%2Fvisitors%3Fperiod%3D7d"
 */
export function signInHref(pathname: string, search: string): string {
  const next = `${pathname}${search === "" || search.startsWith("?") ? search : `?${search}`}`;
  if (next === "/" || pathname === "/sign-in" || returnPath(next) === "") return "/sign-in";
  return `/sign-in?next=${encodeURIComponent(next)}`;
}
