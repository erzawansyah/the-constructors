import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildLanding } from "../build";
import { APP_URL, LANDING_DIR, buildToTemp, htmlPages, read } from "./helpers";

const PAGES = [
  "index.html",
  "docs/index.html",
  "docs/how-it-works/index.html",
  "docs/researchers/index.html",
  "docs/organisations/index.html",
  "docs/taking-a-scale/index.html",
  "docs/faq/index.html",
];

let outDir = "";
beforeAll(() => {
  outDir = buildToTemp(false);
});
afterAll(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe("buildLanding", () => {
  it("writes the seven pages and the three assets", () => {
    for (const page of [...PAGES, "assets/landing.css", "assets/nav.js", "assets/theme.js"]) {
      expect(fs.existsSync(path.join(outDir, page)), page).toBe(true);
    }
  });

  it("leaves no unresolved placeholder in any page", () => {
    for (const [file, html] of htmlPages(outDir)) {
      expect(html, file).not.toMatch(/\{[^}]*\}/);
    }
  });

  it("links to the app with APP_URL and styles the home links as buttons", () => {
    const home = read(outDir, "index.html");
    expect(home).toContain(`href="${APP_URL}"`);
    expect(home).toContain(`<a class="button" href="${APP_URL}"`);
  });

  it("composes the home page: pillars, member cards, bench, ladder and card groups", () => {
    const home = read(outDir, "index.html");
    expect(home).toContain('class="pillars" aria-hidden="true"');
    expect(home.match(/<div class="pillar" /g)).toHaveLength(8);
    expect(home.match(/<li class="member" /g)).toHaveLength(8);
    expect(home.match(/<li class="seat is-/g)).toHaveLength(8);
    expect(home.match(/<div class="card" /g)).toHaveLength(6);
    expect(home.match(/<li class="rung[ "]/g)).toHaveLength(5);
    expect(home).toContain('class="rung-gate"');
    expect(home).toContain('class="rung-max"');
    expect(home.match(/<li class="chip" /g)).toHaveLength(4);
    const clipIds = [...home.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(clipIds).size).toBe(clipIds.length);
    expect(clipIds.length).toBe(16);
  });

  it("sets the theme before the first paint and offers a theme toggle", () => {
    for (const [file, html] of htmlPages(outDir)) {
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head, file).toContain('<script src="/assets/theme.js"></script>');
      expect(html, file).toContain("data-theme-toggle");
    }
  });

  it("links the favicons in every page head", () => {
    for (const [file, html] of htmlPages(outDir)) {
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head, file).toContain('<link rel="icon" href="/favicon.ico" sizes="32x32">');
      expect(head, file).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">');
      expect(head, file).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
    }
  });

  it("loads the three fonts of the app", () => {
    const home = read(outDir, "index.html");
    expect(home).toContain("family=Fraunces");
    expect(home).toContain("family=Rethink+Sans");
    expect(home).toContain("family=DM+Mono");
  });

  it("orders the docs side nav by the order front matter and marks the current page", () => {
    const html = read(outDir, "docs/researchers/index.html");
    const nav = html.slice(html.indexOf('id="docs-nav"'), html.indexOf("</nav>", html.indexOf('id="docs-nav"')));
    const labels = [...nav.matchAll(/<a href="[^"]+"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    expect(labels).toHaveLength(6);
    const urls = [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]);
    expect(urls).toEqual([
      "/docs/",
      "/docs/how-it-works/",
      "/docs/researchers/",
      "/docs/organisations/",
      "/docs/taking-a-scale/",
      "/docs/faq/",
    ]);
    expect(nav).toContain('href="/docs/researchers/" aria-current="page"');
    expect(nav.match(/aria-current/g)).toHaveLength(1);
  });

  it("gives each docs page an On this page list of its h2 headings", () => {
    for (const page of PAGES.slice(1)) {
      const html = read(outDir, page);
      const h2 = [...html.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1]);
      expect(h2.length, page).toBeGreaterThan(0);
      const toc = html.slice(html.indexOf('class="toc"'), html.indexOf("</nav>", html.indexOf('class="toc"')));
      for (const id of h2) expect(toc, `${page} ${id}`).toContain(`href="#${id}"`);
    }
  });

  it("keeps the anchors of the content, each id once", () => {
    const researchers = read(outDir, "docs/researchers/index.html");
    expect(researchers).toContain('<a id="method-interview"></a>');
    expect(researchers).toContain('id="references"');
    for (const [file, html] of htmlPages(outDir)) {
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, file).toBe(ids.length);
    }
  });

  it("wraps tables so they scroll inside the page", () => {
    const html = read(outDir, "docs/faq/index.html");
    expect(html).toContain('<div class="table-wrap"><table>');
  });
});

describe("buildLanding failures", () => {
  const base = () => ({
    contentDir: path.join(LANDING_DIR, "content"),
    publicDir: path.join(outDir, "no-public"),
    outDir: path.join(outDir, "failed"),
    production: false,
  });

  it("fails naming APP_URL when it is not set", () => {
    expect(() => buildLanding({ ...base(), appUrl: undefined })).toThrow(/APP_URL/);
    expect(() => buildLanding({ ...base(), appUrl: "" })).toThrow(/APP_URL/);
  });

  it("fails naming APP_URL when it is not a URL", () => {
    expect(() => buildLanding({ ...base(), appUrl: "nonsense" })).toThrow(/APP_URL/);
  });
});
