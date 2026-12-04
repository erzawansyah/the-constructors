import fs from "node:fs";
import os from "node:os";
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

  it("links each published-scale card to the app's catalog search for that scale", () => {
    const home = read(outDir, "index.html");
    expect(home).toContain(`<a class="scale-link" href="${APP_URL}/?q=Mini-IPIP">`);
    expect(home).toContain(`<a class="scale-link" href="${APP_URL}/?q=IPIP%20Self-Discipline">`);
    expect(home).not.toContain(`<a class="scale-link" href="${APP_URL}">`);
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

  it("keeps the rehearsal sentence in one list item (no placeholder turned into a list marker)", () => {
    const html = read(outDir, "docs/researchers/index.html");
    const start = html.indexOf("Personas are sampled by code");
    expect(start).toBeGreaterThan(0);
    const item = html.slice(start, html.indexOf("</li>", start));
    expect(item).toContain("with a planted factor correlation");
    expect(item).not.toContain("<ol");
  });
});

describe("404 page", () => {
  it("writes 404.html with the shared template, the not-found heading and links to Home and Docs", () => {
    const html = read(outDir, "404.html");
    const copyText = fs.readFileSync(path.join(LANDING_DIR, "..", "app-config", "copy-text.yaml"), "utf8");
    const heading = /not_found_heading: "([^"]+)"/.exec(copyText)?.[1];
    expect(heading).toBeTruthy();
    expect(html).toContain(`<title>${String(heading)}</title>`);
    expect(html).toContain(`<h1>${String(heading)}</h1>`);
    expect(html).toContain('<header class="site-header"');
    expect(html).toContain('<footer class="site-footer"');
    expect(html).toContain('<link rel="stylesheet" href="/assets/landing.css">');
    expect(html).toMatch(/<a class="button" href="\/">Home<\/a>/);
    expect(html).toMatch(/<a class="button button-outline" href="\/docs\/">Docs<\/a>/);
  });

  it("production Caddy serves 404.html with status 404 for unknown root-domain paths", () => {
    const caddyfile = fs.readFileSync(path.join(LANDING_DIR, "..", "deploy", "Caddyfile"), "utf8");
    const root = caddyfile.slice(caddyfile.indexOf("http://{$ROOT_DOMAIN} {"));
    // The block ends at the first closing brace on its own line (LF or CRLF checkouts).
    const end = /\r?\n\}\r?\n/.exec(root);
    const block = end === null ? root : root.slice(0, end.index + end[0].length);
    expect(block).toMatch(/handle_errors 404 \{\s*rewrite \* \/404\.html\s*file_server \{\s*status 404\s*\}\s*\}/);
  });
});

describe("Open Graph tags", () => {
  const ogTags = (html: string) => [...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[a-z]+)" content="([^"]*)">/g)];
  let withSite = "";
  beforeAll(() => {
    withSite = fs.mkdtempSync(path.join(os.tmpdir(), "landing-og-"));
    const publicDir = path.join(withSite, "public");
    fs.mkdirSync(publicDir);
    fs.writeFileSync(path.join(publicDir, "og-image.png"), "TEST ONLY");
    buildLanding({
      contentDir: path.join(LANDING_DIR, "content"),
      publicDir,
      outDir: path.join(withSite, "dist"),
      appUrl: APP_URL,
      siteUrl: "https://site.example.test/",
      production: false,
    });
  });
  afterAll(() => {
    fs.rmSync(withSite, { recursive: true, force: true });
  });

  it("without SITE_URL: og:title, og:description, og:type and twitter:card only", () => {
    const tags = ogTags(read(outDir, "docs/faq/index.html"));
    expect(tags.map((m) => m[1])).toEqual(["og:title", "og:description", "og:type", "twitter:card"]);
    expect(Object.fromEntries(tags.map((m) => [m[1], m[2]]))).toMatchObject({
      "og:type": "website",
      "twitter:card": "summary_large_image",
    });
  });

  it("with SITE_URL and og-image.png: absolute og:url and og:image", () => {
    const docs = Object.fromEntries(
      ogTags(read(path.join(withSite, "dist"), "docs/faq/index.html")).map((m) => [m[1], m[2]]),
    );
    expect(docs["og:url"]).toBe("https://site.example.test/docs/faq/");
    expect(docs["og:image"]).toBe("https://site.example.test/og-image.png");
    const home = Object.fromEntries(
      ogTags(read(path.join(withSite, "dist"), "index.html")).map((m) => [m[1], m[2]]),
    );
    expect(home["og:url"]).toBe("https://site.example.test/");
  });

  it("fails naming SITE_URL when it is not an http(s) URL", () => {
    expect(() =>
      buildLanding({
        contentDir: path.join(LANDING_DIR, "content"),
        publicDir: path.join(withSite, "public"),
        outDir: path.join(withSite, "bad"),
        appUrl: APP_URL,
        siteUrl: "nonsense",
        production: false,
      }),
    ).toThrow(/SITE_URL/);
  });
});

describe("landing styles", () => {
  it("anchored headings scroll below the sticky header", () => {
    const css = fs.readFileSync(path.join(LANDING_DIR, "build", "assets", "landing.css"), "utf8");
    const header = /\.site-header \.bar \{[^}]*min-height: (\d+)px;/.exec(css);
    const anchors = /\.prose a\[id\] \{\s*scroll-margin-top: ([\d.]+)rem;/.exec(css);
    expect(header).not.toBeNull();
    expect(anchors).not.toBeNull();
    // The header bar plus its 1px border must fit inside the scroll margin (1rem = 16px).
    expect(Number(anchors?.[1]) * 16).toBeGreaterThan(Number(header?.[1]) + 1);
  });
});

describe("landing content", () => {
  // A placeholder resolves to a number, so a line that starts with one followed by "." or ")"
  // becomes an ordered-list marker ("1)", "100.") and breaks the sentence.
  it("has no line that starts with a placeholder immediately followed by '.' or ')'", () => {
    const contentDir = path.join(LANDING_DIR, "content");
    const offending: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".md")) {
          fs.readFileSync(full, "utf8")
            .split(/\r?\n/)
            .forEach((line, i) => {
              if (/^\s*\{[a-z]+:[^}]*\}[.)]/.test(line)) {
                offending.push(`${path.relative(contentDir, full)}:${String(i + 1)}`);
              }
            });
        }
      }
    };
    walk(contentDir);
    expect(offending).toEqual([]);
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
