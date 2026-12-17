/**
 * @name trimSlash
 * @description `url` without its trailing slashes, so a path can be appended to a base URL that
 * was configured with or without one.
 *
 * @example
 * trimSlash("https://api.example.com//"); // "https://api.example.com"
 */
export function trimSlash(url: string) {
  let base = url;
  while (base.endsWith("/")) base = base.slice(0, -1);
  return base;
}
