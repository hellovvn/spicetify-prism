// Links that arrive from outside (GitHub's release answer, the relay's answer) are only
// opened when they lead to Prism's own GitHub pages.

const REPO_URL = "https://github.com/hellovvn/spicetify-prism/";

/** The link, tidied up, or null when it isn't one of the repo's own pages. */
export function repoLink(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    // URL works out "/../" first, so a path can't climb out of the repo.
    const { href } = new URL(url);
    return href.startsWith(REPO_URL) ? href : null;
  } catch {
    return null;
  }
}
