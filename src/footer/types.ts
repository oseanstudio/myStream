// Shape of the punktfunk footer global in the shared unom Payload CMS. Kept
// structural (every field optional + nullable) so both consumers can hand the
// view their CMS payload directly — the marketing site via the typed
// `@unom/cms` SDK, the docs via a plain `fetch` — without a type dance.

export interface FooterEntry {
	id?: string | null;
	label?: string | null;
	to?: string | null;
}

export interface FooterSection {
	id?: string | null;
	title?: string | null;
	entries?: FooterEntry[] | null;
}

export interface Social {
	id?: string | null;
	platform?: string | null;
	url?: string | null;
	label?: string | null;
}

export interface FooterData {
	tagline?: string | null;
	sections?: FooterSection[] | null;
	socials?: Social[] | null;
}
