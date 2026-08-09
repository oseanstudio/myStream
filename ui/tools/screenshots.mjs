// Capture screenshots from the built Storybook — the same harness the console uses
// (punktfunk/web/tools/screenshots.mjs): headless Chromium over storybook-static, every
// story, rendered entirely from fixtures. No host required, no network required.
//
// This is the visual baseline for UI work: shoot it before a change and after, and the
// diff is the review. Both themes are captured, because the console pins dark but the
// palette has a light half that nothing else exercises.
//
//   bun run build-storybook            # produce ./storybook-static
//   bun run screenshots                # → ./screenshots/<theme>/<story-id>.png
//
// Env knobs: OUT (output dir), STORYBOOK_STATIC (input dir), SETTLE (ms after the page
// looks ready), WIDTH/HEIGHT/SCALE (viewport, default 1440x900@2x), ONLY (comma-separated
// story-id substring filter), THEMES (comma-separated subset of dark,light).

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "playwright";

const ROOT = resolve(process.env.STORYBOOK_STATIC ?? "storybook-static");
const OUT = resolve(process.env.OUT ?? "screenshots");
// The Library grid staggers its cards in with up to ~0.96s of delay on top of a 0.4s
// entry, and motion/react drives that from JS — no CSS override shortens it. Anything
// under ~1.4s photographs a half-faded grid, so the default has to clear it.
const SETTLE = Number(process.env.SETTLE ?? 1500);
const WIDTH = Number(process.env.WIDTH ?? 1440);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
const SCALE = Number(process.env.SCALE ?? 2);
const ONLY = (process.env.ONLY ?? "")
	.split(",")
	.map((s) => s.trim())
	.filter(Boolean);
const THEMES = (process.env.THEMES ?? "dark,light")
	.split(",")
	.map((s) => s.trim())
	.filter((s) => s === "dark" || s === "light");

// Everything except the generated docs pages — those are Storybook's own chrome, not ours.
const TITLE_PREFIXES = ["Pages/", "Shell/", "Components/", "Foundations/"];

const MIME = {
	".html": "text/html",
	".js": "text/javascript",
	".mjs": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".map": "application/json",
	".ico": "image/x-icon",
};

function staticServer(rootDir) {
	return createServer(async (req, res) => {
		try {
			const url = new URL(req.url, "http://localhost");
			let path = decodeURIComponent(url.pathname);
			if (path.endsWith("/")) path += "index.html";
			// Contain the path to rootDir (no traversal).
			const filePath = normalize(join(rootDir, path));
			if (!filePath.startsWith(rootDir)) {
				res.writeHead(403).end();
				return;
			}
			const body = await readFile(filePath);
			res.writeHead(200, {
				"content-type": MIME[extname(filePath)] ?? "application/octet-stream",
			});
			res.end(body);
		} catch {
			res.writeHead(404).end();
		}
	});
}

async function listStories(rootDir) {
	const indexPath = join(rootDir, "index.json");
	if (!existsSync(indexPath)) {
		throw new Error(
			`${indexPath} not found — run \`bun run build-storybook\` first`,
		);
	}
	const index = JSON.parse(await readFile(indexPath, "utf8"));
	const entries = Object.values(index.entries ?? index.stories ?? {});
	return entries
		.filter((e) => e.type === "story" || e.type === undefined)
		.filter((e) => TITLE_PREFIXES.some((p) => (e.title ?? "").startsWith(p)))
		.filter((e) => ONLY.length === 0 || ONLY.some((f) => e.id.includes(f)))
		.sort((a, b) => a.id.localeCompare(b.id));
}

async function main() {
	if (!existsSync(ROOT)) {
		throw new Error(
			`${ROOT} not found — run \`bun run build-storybook\` first`,
		);
	}
	if (THEMES.length === 0)
		throw new Error("THEMES matched neither dark nor light");
	const stories = await listStories(ROOT);
	if (stories.length === 0) throw new Error("no matching stories found");

	const server = staticServer(ROOT);
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	const port = server.address().port;

	const browser = await chromium.launch({
		args: ["--force-color-profile=srgb"],
	});

	let ok = 0;
	let total = 0;
	for (const theme of THEMES) {
		const dir = join(OUT, theme);
		await mkdir(dir, { recursive: true });
		// Match the OS-level preference to the story's own theme global, so anything
		// keyed off prefers-color-scheme agrees with the `.dark` class the preview sets.
		const context = await browser.newContext({
			viewport: { width: WIDTH, height: HEIGHT },
			deviceScaleFactor: SCALE,
			colorScheme: theme,
		});
		for (const story of stories) {
			total++;
			const page = await context.newPage();
			// `globals` drives the preview's theme toolbar from the URL — the same switch a
			// human flips, so a screenshot cannot diverge from what the canvas shows.
			const url =
				`http://127.0.0.1:${port}/iframe.html?id=${encodeURIComponent(story.id)}` +
				`&viewMode=story&globals=theme:${theme}`;
			try {
				await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
				// Story root mounted with real content.
				await page.waitForSelector("#storybook-root > *", { timeout: 20_000 });
				// Web fonts settled (else text reflows / falls back in the shot).
				await page.evaluate(() => document.fonts.ready);
				await page.waitForTimeout(SETTLE);
				const file = join(dir, `${story.id}.png`);
				await page.screenshot({ path: file });
				console.log(`ok ${theme}/${story.id}`);
				ok++;
			} catch (e) {
				console.warn(`FAIL ${theme}/${story.id}: ${e.message}`);
			} finally {
				await page.close();
			}
		}
		await context.close();
	}

	await browser.close();
	await new Promise((r) => server.close(r));
	console.log(`\n${ok}/${total} shots captured -> ${OUT}`);
	if (ok === 0) process.exit(1);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
