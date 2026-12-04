/**
 * Loads a content file: front matter, placeholders, figures, then markdown to
 * HTML. Headings get ids and the h2 headings are recorded for the page's table
 * of contents.
 */
import fs from "node:fs";
import path from "node:path";
import { Marked } from "marked";
import YAML from "yaml";
import { replaceFigures } from "./figure";
import { resolvePlaceholders, type PlaceholderContext } from "./placeholders";

export interface PageMeta {
  slug: string;
  title: string;
  nav_label: string;
  description: string;
  order: number;
}

export interface Heading {
  id: string;
  text: string;
}

export interface Page {
  meta: PageMeta;
  html: string;
  headings: Heading[];
}

export interface RenderOptions {
  context: PlaceholderContext;
  publicDir: string;
  production: boolean;
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function parseMeta(raw: unknown, source: string): PageMeta {
  const data = (raw ?? {}) as Record<string, unknown>;
  for (const key of ["slug", "title", "nav_label", "description"]) {
    if (typeof data[key] !== "string" || data[key] === "") {
      throw new Error(`${source}: front matter needs a non-empty ${key}`);
    }
  }
  if (typeof data.order !== "number") {
    throw new Error(`${source}: front matter needs a numeric order`);
  }
  return {
    slug: data.slug as string,
    title: data.title as string,
    nav_label: data.nav_label as string,
    description: data.description as string,
    order: data.order,
  };
}

/** Lower-case, hyphen-separated id from heading text. */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "section" : slug;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

/** Renders markdown (placeholders and figures already resolved) to HTML. */
export function renderMarkdown(markdown: string): {
  html: string;
  headings: Heading[];
} {
  const headings: Heading[] = [];
  const used = new Set<string>();

  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(token) {
        const inner = this.parser.parseInline(token.tokens);
        if (token.depth !== 2 && token.depth !== 3) {
          return `<h${token.depth}>${inner}</h${token.depth}>\n`;
        }
        const base = slugify(stripTags(inner).replace(/&[#a-z0-9]+;/gi, ""));
        let id = base;
        for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
        used.add(id);
        if (token.depth === 2) headings.push({ id, text: stripTags(inner) });
        return `<h${token.depth} id="${id}">${inner}</h${token.depth}>\n`;
      },
    },
  });

  let html = marked.parse(markdown, { async: false });
  // marked wraps a line holding only an anchor in a paragraph. Unwrap it so no
  // empty <p> remains, then drop anchors that repeat the next heading's id.
  html = html.replace(/<p>(<a id="[^"]+"><\/a>)<\/p>/g, "$1");
  html = html.replace(/<a id="([^"]+)"><\/a>\s*(<h[23] id="\1">)/g, "$2");
  // Tables scroll inside their own wrapper so the page never scrolls sideways.
  html = html
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, "</table></div>");
  return { html, headings };
}

/** Reads and renders one content file. */
export function loadPage(file: string, options: RenderOptions): Page {
  const source = path.posix.join("landing/content", path.basename(file));
  const text = fs.readFileSync(file, "utf8");
  const match = FRONT_MATTER.exec(text);
  if (!match) throw new Error(`${source}: front matter is missing`);

  const meta = parseMeta(YAML.parse(match[1]), source);
  const resolved = resolvePlaceholders(
    text.slice(match[0].length),
    options.context,
    source,
  );
  const withFigures = replaceFigures(resolved, {
    publicDir: options.publicDir,
    production: options.production,
    source,
  });
  return { meta, ...renderMarkdown(withFigures) };
}

/** Output path of a page, relative to the output directory. */
export function outputPath(slug: string): string {
  if (slug === "home") return "index.html";
  if (slug === "index") return path.join("docs", "index.html");
  return path.join("docs", slug, "index.html");
}

/** Public URL path of a page. */
export function pageUrl(slug: string): string {
  if (slug === "home") return "/";
  if (slug === "index") return "/docs/";
  return `/docs/${slug}/`;
}
