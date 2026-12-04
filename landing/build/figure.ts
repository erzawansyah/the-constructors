/**
 * <Figure id src ratio alt caption /> tags in the markdown become an HTML
 * figure. A missing image file renders a dashed box in a development build and
 * nothing in a production build.
 */
import fs from "node:fs";
import path from "node:path";

export interface FigureOptions {
  /** Directory the `src` attribute resolves against (landing/public). */
  publicDir: string;
  /** Production builds omit figures whose file is missing. */
  production: boolean;
  /** Source file name for error messages. */
  source: string;
}

const FIGURE_TAG = /<Figure\b([^>]*?)\/>/g;
const ATTRIBUTE = /([a-z]+)="([^"]*)"/g;

/** Escapes text for an HTML body or a double-quoted attribute. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseAttributes(raw: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of raw.matchAll(ATTRIBUTE)) {
    attributes[match[1]] = match[2];
  }
  return attributes;
}

/** Renders one figure from its attributes. */
export function renderFigure(
  attributes: Record<string, string>,
  options: FigureOptions,
): string {
  const { id, src, ratio, alt, caption } = attributes;
  for (const [name, value] of Object.entries({ id, src, ratio, alt, caption })) {
    if (value === undefined || value === "") {
      throw new Error(`${options.source}: <Figure> is missing the ${name} attribute`);
    }
  }
  if (!/^\d+:\d+$/.test(ratio)) {
    throw new Error(`${options.source}: <Figure id="${id}"> ratio must look like 16:9`);
  }
  if (src.includes("..") || !src.startsWith("/")) {
    throw new Error(`${options.source}: <Figure id="${id}"> src must be an absolute path without ..`);
  }
  const [w, h] = ratio.split(":");
  const style = `aspect-ratio: ${w} / ${h}`;
  const figureId = `fig-${escapeHtml(id)}`;
  const text = `<figcaption>${escapeHtml(caption)}</figcaption>`;

  if (fs.existsSync(path.join(options.publicDir, src))) {
    return [
      `<figure class="figure" id="${figureId}">`,
      // The ratio sits on the image so the caption does not stretch the box.
      `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" style="${style}">`,
      text,
      "</figure>",
    ].join("\n");
  }
  if (options.production) return "";
  return [
    `<figure class="figure figure-missing" id="${figureId}">`,
    `<div class="figure-box" role="img" aria-label="${escapeHtml(alt)}" style="${style}">${escapeHtml(id)}: ${escapeHtml(alt)}</div>`,
    text,
    "</figure>",
  ].join("\n");
}

/** Replaces every <Figure ... /> tag in `markdown`. */
export function replaceFigures(markdown: string, options: FigureOptions): string {
  return markdown.replace(FIGURE_TAG, (_tag, raw: string) =>
    renderFigure(parseAttributes(raw), options),
  );
}
