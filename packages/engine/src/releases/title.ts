export const releaseTitlePrefix = "Release ";

const maxTitle = 120;

export const maxReleaseTitleName = maxTitle - releaseTitlePrefix.length;

/**
 * @name releaseTitle
 * @description The title of a release annotation: `Release ` and the release name.
 *
 * @example
 * releaseTitle("v1.2.0"); // "Release v1.2.0"
 */
export function releaseTitle(release: string): string {
  return `${releaseTitlePrefix}${release}`;
}
