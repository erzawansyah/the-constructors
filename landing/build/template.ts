/**
 * The one page template shared by the home page and every docs page.
 * CSS and JS are external files (/assets/landing.css, /assets/nav.js); the
 * fonts (Fraunces, Rethink Sans, DM Mono) load from Google Fonts.
 */
import { escapeHtml } from "./figure";
import type { Heading } from "./markdown";
import { AGENT_COLORS, MEMBER_STAGES } from "./portraits";

/** Chrome strings: the only visible text this template adds to the content. */
const CHROME = {
  skip: "Skip to content",
  brand: "The Constructors",
  home: "Home",
  howItWorks: "How it works",
  docs: "Docs",
  openApp: "Open the app",
  menu: "Menu",
  onThisPage: "On this page",
  mainNav: "Main",
  footerNav: "Footer",
  license: "Open source under the MIT License",
  source: "Source code",
  darkMode: "Dark mode",
} as const;

const ICON_MENU =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
const ICON_MOON =
  '<svg class="icon-moon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>';
const ICON_SUN =
  '<svg class="icon-sun" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

const SOURCE_URL = "https://github.com/erzawansyah/the-constructors";

const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT,WONK@0,9..144,400..900,0..100,0..1;1,9..144,400..900,0..100,0..1&family=Rethink+Sans:wght@400..800&family=DM+Mono:wght@400;500&display=swap";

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
  /** Validated SITE_URL (no trailing slash); absolute Open Graph URLs need it. */
  siteUrl?: string;
  /** The page's own URL path ("/", "/docs/faq/"); absent for the not-found page. */
  path?: string;
  /** True when landing/public holds og-image.png, so og:image can point at it. */
  hasOgImage?: boolean;
}

/** Published by the build from landing/public (1200 x 630). */
export const OG_IMAGE_PATH = "/og-image.png";

/** Open Graph and Twitter card tags. Absolute URLs only when SITE_URL is set. */
function socialMeta(input: PageInput): string[] {
  const meta = (property: string, content: string) =>
    `<meta property="${property}" content="${escapeHtml(content)}">`;
  const tags = [
    meta("og:title", input.title),
    meta("og:description", input.description),
    meta("og:type", "website"),
    `<meta name="twitter:card" content="summary_large_image">`,
  ];
  if (input.siteUrl !== undefined) {
    if (input.path !== undefined) tags.push(meta("og:url", `${input.siteUrl}${input.path}`));
    if (input.hasOgImage === true) tags.push(meta("og:image", `${input.siteUrl}${OG_IMAGE_PATH}`));
  }
  return tags;
}

/** A button that nav.js reveals; without JS the nav it controls stays visible. */
function toggle(label: string, controls: string): string {
  return `<button type="button" class="nav-toggle" data-nav-toggle aria-expanded="false" aria-controls="${controls}" hidden>${label}</button>`;
}

/** Eight dots in the member colours, before the name. */
function brandMark(): string {
  const dots = MEMBER_STAGES.map((s) => `<i style="background: ${AGENT_COLORS[s].color}"></i>`).join("");
  return `<span class="brand-dots" aria-hidden="true">${dots}</span>`;
}

function header(input: PageInput): string {
  const app = escapeHtml(input.appUrl);
  const current = (url: string) =>
    input.docsLinks.some((l) => l.current && l.url === url) ? ' aria-current="page"' : "";
  return [
    '<header class="site-header"><div class="bar">',
    `<a class="brand" href="/">${brandMark()}<span>${CHROME.brand}</span></a>`,
    `<nav id="site-nav" class="nav-collapsible site-nav" aria-label="${CHROME.mainNav}">`,
    `<a class="nav-link" href="/docs/how-it-works/"${current("/docs/how-it-works/")}>${CHROME.howItWorks}</a>`,
    `<a class="nav-link" href="/docs/"${current("/docs/")}>${CHROME.docs}</a>`,
    `<a class="button button-small" href="${app}">${CHROME.openApp}</a>`,
    "</nav>",
    '<div class="header-tools">',
    `<button type="button" class="icon-button theme-toggle" data-theme-toggle aria-pressed="false" aria-label="${CHROME.darkMode}" title="${CHROME.darkMode}" hidden>${ICON_MOON}${ICON_SUN}</button>`,
    `<button type="button" class="icon-button nav-toggle" data-nav-toggle data-dropdown aria-expanded="false" aria-controls="site-nav" aria-label="${CHROME.menu}" hidden>${ICON_MENU}</button>`,
    "</div>",
    "</div></header>",
  ].join("\n");
}

function footer(input: PageInput): string {
  return [
    '<footer class="site-footer"><div class="bar">',
    `<p class="footer-brand">${brandMark()}<span>${CHROME.brand} · ${CHROME.license}</span></p>`,
    `<nav aria-label="${CHROME.footerNav}">`,
    `<a href="/">${CHROME.home}</a>`,
    `<a href="/docs/">${CHROME.docs}</a>`,
    `<a href="${escapeHtml(input.appUrl)}">${CHROME.openApp}</a>`,
    `<a href="${SOURCE_URL}">${CHROME.source}</a>`,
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

/**
 * The not-found page (written as 404.html and served by Caddy for unknown
 * paths): the shared frame, the heading and links to Home and Docs.
 */
export function renderNotFound(input: {
  heading: string;
  appUrl: string;
  docsLinks: DocsLink[];
  siteUrl?: string;
}): string {
  const body = [
    '<section class="section not-found"><div class="wrap">',
    `<h1>${escapeHtml(input.heading)}</h1>`,
    '<p class="not-found-links">',
    `<a class="button" href="/">${CHROME.home}</a>`,
    `<a class="button button-outline" href="/docs/">${CHROME.docs}</a>`,
    "</p>",
    "</div></section>",
  ].join("\n");
  return renderDocument({
    title: input.heading,
    description: input.heading,
    appUrl: input.appUrl,
    kind: "home",
    body,
    headings: [],
    docsLinks: input.docsLinks.map((l) => ({ ...l, current: false })),
    ...(input.siteUrl === undefined ? {} : { siteUrl: input.siteUrl }),
  });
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
    '<link rel="icon" href="/favicon.ico" sizes="32x32">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    `<title>${escapeHtml(input.title)}</title>`,
    `<meta name="description" content="${escapeHtml(input.description)}">`,
    ...socialMeta(input),
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    `<link rel="stylesheet" href="${escapeHtml(FONTS_URL)}">`,
    '<link rel="stylesheet" href="/assets/landing.css">',
    '<script src="/assets/theme.js"></script>',
    '<script src="/assets/nav.js" defer></script>',
    "</head>",
    `<body class="page-${input.kind}">`,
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
