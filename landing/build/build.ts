/**
 * Static landing and docs build: `npm run landing:build`.
 * Reads landing/content, resolves placeholders from the app configuration,
 * and writes the site to landing/dist. APP_URL must be set in the environment.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LoadOptions } from "../../src/lib/config";
import { composeHome } from "./home";
import { loadPage, outputPath, pageUrl, type Page } from "./markdown";
import { resolvePlaceholders, validAppUrl, validSiteUrl } from "./placeholders";
import { OG_IMAGE_PATH, renderDocument, renderNotFound, type DocsLink } from "./template";

export interface BuildOptions {
  contentDir: string;
  publicDir: string;
  outDir: string;
  /** Value of APP_URL (undefined or empty fails the build). */
  appUrl: string | undefined;
  /** Value of SITE_URL (optional): the public origin, for absolute Open Graph URLs. */
  siteUrl?: string | undefined;
  /** Production builds leave out figures whose image file is missing. */
  production: boolean;
  /** Config loader options (default: the committed app-config). */
  configOptions?: LoadOptions;
}

const BUILD_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = ["landing.css", "nav.js", "theme.js"];

function writeFile(outDir: string, relative: string, text: string, written: string[]) {
  const target = path.join(outDir, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  written.push(relative);
}

function loadPages(options: BuildOptions, appUrl: string): Page[] {
  const files = fs
    .readdirSync(options.contentDir)
    .filter((name) => name.endsWith(".md"))
    .sort();
  const pages = files.map((name) =>
    loadPage(path.join(options.contentDir, name), {
      context: { appUrl, configOptions: options.configOptions },
      publicDir: options.publicDir,
      production: options.production,
    }),
  );
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(page.meta.slug)) {
      throw new Error(`landing build: two pages use the slug ${page.meta.slug}`);
    }
    seen.add(page.meta.slug);
  }
  for (const required of ["home", "index"]) {
    if (!seen.has(required)) {
      throw new Error(`landing build: no page has the slug ${required}`);
    }
  }
  return pages;
}

/** Builds the site into `outDir` and returns the written paths (relative to it). */
export function buildLanding(options: BuildOptions): string[] {
  let appUrl: string;
  let siteUrl: string | undefined;
  try {
    appUrl = validAppUrl(options.appUrl);
    siteUrl = validSiteUrl(options.siteUrl);
  } catch (error) {
    throw new Error(`landing build: ${(error as Error).message}`);
  }
  const hasOgImage = fs.existsSync(path.join(options.publicDir, OG_IMAGE_PATH.slice(1)));

  const pages = loadPages(options, appUrl);
  const docs = pages
    .filter((p) => p.meta.slug !== "home")
    .sort((a, b) => a.meta.order - b.meta.order || a.meta.nav_label.localeCompare(b.meta.nav_label));

  // Empty the folder instead of removing it: a running Caddy bind-mounts it, and a
  // new directory would leave that mount pointing at the deleted one.
  fs.mkdirSync(options.outDir, { recursive: true });
  for (const entry of fs.readdirSync(options.outDir)) {
    fs.rmSync(path.join(options.outDir, entry), { recursive: true, force: true });
  }
  const written: string[] = [];

  for (const page of pages) {
    const isHome = page.meta.slug === "home";
    const docsLinks: DocsLink[] = docs.map((d) => ({
      url: pageUrl(d.meta.slug),
      label: d.meta.nav_label,
      current: d.meta.slug === page.meta.slug,
    }));
    const html = renderDocument({
      title: page.meta.title,
      description: page.meta.description,
      appUrl,
      kind: isHome ? "home" : "docs",
      body: isHome ? composeHome(page.html, appUrl) : page.html,
      headings: page.headings,
      docsLinks,
      path: pageUrl(page.meta.slug),
      hasOgImage,
      ...(siteUrl === undefined ? {} : { siteUrl }),
    });
    writeFile(options.outDir, outputPath(page.meta.slug), html, written);
  }

  // Served by Caddy (handle_errors) for every unknown path of the root domain.
  const notFoundHeading = resolvePlaceholders(
    "{copy:site.not_found_heading}",
    { appUrl, configOptions: options.configOptions },
    "404.html",
  );
  writeFile(
    options.outDir,
    "404.html",
    renderNotFound({
      heading: notFoundHeading,
      appUrl,
      docsLinks: docs.map((d) => ({ url: pageUrl(d.meta.slug), label: d.meta.nav_label, current: false })),
      ...(siteUrl === undefined ? {} : { siteUrl }),
    }),
    written,
  );

  for (const name of ASSETS) {
    const text = fs.readFileSync(path.join(BUILD_DIR, "assets", name), "utf8");
    writeFile(options.outDir, path.join("assets", name), text, written);
  }

  if (fs.existsSync(options.publicDir)) {
    fs.cpSync(options.publicDir, options.outDir, { recursive: true });
    written.push("(files from landing/public)");
  }
  return written;
}

function main(): void {
  const landingDir = path.resolve(BUILD_DIR, "..");
  try {
    const written = buildLanding({
      contentDir: path.join(landingDir, "content"),
      publicDir: path.join(landingDir, "public"),
      outDir: path.join(landingDir, "dist"),
      appUrl: process.env.APP_URL,
      siteUrl: process.env.SITE_URL,
      production: process.env.NODE_ENV === "production",
    });
    console.log(`Wrote ${written.length} entries to landing/dist:`);
    for (const file of written) console.log(`  ${file}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

// Run only when started directly (tsx landing/build/build.ts), not when imported by tests.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
