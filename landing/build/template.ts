/**
 * The one page template shared by the home page and every docs page.
 * CSS and JS are external files (/assets/landing.css, /assets/nav.js).
 */
import { escapeHtml } from "./figure";
import type { Heading } from "./markdown";

/** Chrome strings: the only visible text this template adds to the content. */
const CHROME = {
  skip: "Skip to content",
  home: "Home",
  docs: "Docs",
  openApp: "Open the app",
  menu: "Menu",
  onThisPage: "On this page",
  mainNav: "Main",
  footerNav: "Footer",
} as const;

export interface DocsLink {
  url: string;
  label: string;
  current: boolean;
}

export interface PageInput {
  title: string;
  description: string;
  appUrl: string;
  /** "home" pages put `body` straight into main; docs pages add the side nav, TOC and article. */
  kind: "home" | "docs";
  body: string;
  headings: Heading[];
  /** Docs pages in `order`, with the current page flagged. */
  docsLinks: DocsLink[];
}

/** A button that nav.js reveals; without JS the nav it controls stays visible. */
function toggle(label: string, controls: string): string {
  return `<button type="button" class="nav-toggle" data-nav-toggle aria-expanded="false" aria-controls="${controls}" hidden>${label}</button>`;
}

function header(input: PageInput): string {
  const app = escapeHtml(input.appUrl);
  return [
    '<header class="site-header"><div class="bar">',
    `<a class="brand" href="/">The Constructors</a>`,
    toggle(CHROME.menu, "site-nav"),
    `<nav id="site-nav" class="nav-collapsible site-nav" aria-label="${CHROME.mainNav}">`,
    `<a href="/">${CHROME.home}</a>`,
    `<a href="/docs/">${CHROME.docs}</a>`,
    `<a class="button" href="${app}">${CHROME.openApp}</a>`,
    "</nav>",
    "</div></header>",
  ].join("\n");
}

function footer(input: PageInput): string {
  return [
    '<footer class="site-footer"><div class="bar">',
    `<nav aria-label="${CHROME.footerNav}">`,
    `<a href="/">${CHROME.home}</a>`,
    `<a href="/docs/">${CHROME.docs}</a>`,
    `<a href="${escapeHtml(input.appUrl)}">${CHROME.openApp}</a>`,
    "</nav>",
    "</div></footer>",
  ].join("\n");
}

function docsNav(links: DocsLink[]): string {
  const items = links
    .map((l) => {
      const current = l.current ? ' aria-current="page"' : "";
      return `<li><a href="${l.url}"${current}>${escapeHtml(l.label)}</a></li>`;
    })
    .join("\n");
  return [
    '<div class="docs-side">',
    toggle(CHROME.docs, "docs-nav"),
    `<nav id="docs-nav" class="nav-collapsible docs-nav" aria-label="${CHROME.docs}">`,
    `<ul>\n${items}\n</ul>`,
    "</nav>",
    "</div>",
  ].join("\n");
}

function onThisPage(headings: Heading[]): string {
  if (headings.length === 0) return "";
  const items = headings
    .map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`)
    .join("\n");
  return `<nav class="toc" aria-label="${CHROME.onThisPage}">\n<p class="toc-title">${CHROME.onThisPage}</p>\n<ul>\n${items}\n</ul>\n</nav>`;
}

function main(input: PageInput): string {
  if (input.kind === "home") return input.body;
  return [
    '<div class="docs-layout">',
    docsNav(input.docsLinks),
    '<div class="docs-main">',
    onThisPage(input.headings),
    `<article class="prose">\n${input.body}\n</article>`,
    "</div>",
    "</div>",
  ].join("\n");
}

/** The complete HTML document of one page. */
export function renderDocument(input: PageInput): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${escapeHtml(input.title)}</title>`,
    `<meta name="description" content="${escapeHtml(input.description)}">`,
    '<link rel="stylesheet" href="/assets/landing.css">',
    '<script src="/assets/nav.js" defer></script>',
    "</head>",
    "<body>",
    `<a class="skip-link" href="#main">${CHROME.skip}</a>`,
    header(input),
    `<main id="main" class="main-${input.kind}">`,
    main(input),
    "</main>",
    footer(input),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
