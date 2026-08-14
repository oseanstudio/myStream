// Where a user actually gets the other half of this plugin.
//
// Until now nothing in the console said this, on any screen: the first-run text told people to
// "double-click punktfunk-sync.pext" without ever saying where a .pext comes from, and the only
// copy that existed lived in the repo README — pointing at a CI *artifact*, which means signing in
// to Gitea, opening a workflow run and unzipping a build. That is not a download link.

/** The repo's releases, newest first. */
export const RELEASES_URL =
	"https://git.unom.io/unom/punktfunk-plugin-playnite/releases";

/**
 * The newest release's page, where `punktfunk-sync.pext` is attached.
 *
 * Gitea serves `/releases/latest` as a 303 to the current tag's page (verified against
 * git.unom.io). It has no GitHub-style `/releases/latest/download/<file>` route — that 404s — so
 * this lands on the page and the user picks the asset, rather than pretending to be a direct file
 * link that would break the moment it is clicked.
 */
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`;
