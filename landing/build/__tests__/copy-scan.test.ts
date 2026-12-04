/**
 * Copy-rule scan of every rendered page. Reuses the lists of the config copy
 * test (src/lib/config/__tests__/copy-rules.ts). Only the References section
 * of the researchers page is left out, because it quotes published titles.
 */
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DIAGNOSIS_PATTERN,
  DIAGNOSTIC_TERMS,
  FORBIDDEN_PHRASES,
  VALIDATION_PATTERN,
  termPattern,
} from "../../../src/lib/config/__tests__/copy-rules";
import { buildToTemp, htmlPages } from "./helpers";

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

/** Visible text of a page: scripts, styles and tags removed, entities decoded. */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity) => {
      if (ENTITIES[entity] !== undefined) return ENTITIES[entity];
      const code = /^&#x([0-9a-f]+);$/i.exec(entity) ?? /^&#(\d+);$/.exec(entity);
      if (!code) return " ";
      const n = entity.startsWith("&#x") ? parseInt(code[1], 16) : Number(code[1]);
      return String.fromCodePoint(n);
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Every rule the text breaks, as readable strings. */
export function findViolations(text: string): string[] {
  const hits: string[] = [];
  for (const phrase of FORBIDDEN_PHRASES) {
    if (termPattern(phrase).test(text)) hits.push(`forbidden phrase "${phrase}"`);
  }
  if (VALIDATION_PATTERN.test(text)) hits.push('"validation" outside "not validation"');
  for (const term of DIAGNOSTIC_TERMS) {
    if (termPattern(term).test(text)) hits.push(`diagnostic term "${term}"`);
  }
  if (DIAGNOSIS_PATTERN.test(text)) hits.push('"diagnosis" outside "not a diagnosis"');
  return hits;
}

/** The researchers page without its References section (up to the end of the article). */
function withoutReferences(html: string): string {
  const start = html.indexOf('<h2 id="references"');
  const end = html.indexOf("</article>", start);
  if (start === -1 || end === -1) {
    throw new Error("the researchers page has no References section to exclude");
  }
  return html.slice(0, start) + html.slice(end);
}

let outDir = "";
let pages: [string, string][] = [];
beforeAll(() => {
  outDir = buildToTemp(false);
  pages = htmlPages(outDir);
});
afterAll(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe("landing copy scan", () => {
  it("scans the seven content pages and the 404 page", () => {
    expect(pages).toHaveLength(8);
    expect(pages.map(([file]) => file)).toContain("404.html");
  });

  it("finds no forbidden or diagnostic wording in any page", () => {
    for (const [file, html] of pages) {
      const scanned = file.includes("researchers") ? withoutReferences(html) : html;
      const hits = findViolations(visibleText(scanned));
      expect(hits, `${file}: ${hits.join("; ")}`).toEqual([]);
    }
  });

  it("scans the page text and not the markup", () => {
    const text = visibleText(
      '<style>.a{}</style><p class="x">Tom &amp; Jerry&#39;s</p><script>var a;</script>',
    );
    expect(text).toBe("Tom & Jerry's");
  });

  it("catches a violation in a synthetic page and allows the negated forms", () => {
    expect(findViolations("This is a pilot study with Validation by experts.")).toEqual([
      'forbidden phrase "pilot study"',
      '"validation" outside "not validation"',
    ]);
    expect(findViolations("You have depression. A diagnosis follows.")).toEqual([
      'diagnostic term "you have"',
      'diagnostic term "depression"',
      '"diagnosis" outside "not a diagnosis"',
    ]);
    expect(findViolations("Not validation, and not a diagnosis.")).toEqual([]);
  });

  it("applies the only exclusion to the researchers References section", () => {
    const html = '<article><p>Body</p><h2 id="references">References</h2><p>pilot study</p></article>';
    expect(findViolations(visibleText(withoutReferences(html)))).toEqual([]);
    expect(findViolations(visibleText(html))).toEqual(['forbidden phrase "pilot study"']);
  });
});
