import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renderFigure, replaceFigures } from "../figure";

const attributes = {
  id: "F-01",
  src: "/docs/f01.png",
  ratio: "16:9",
  alt: "A <test> picture",
  caption: "Caption text",
};

const dirs: string[] = [];
function tempPublic(withFile: boolean): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "landing-public-"));
  dirs.push(dir);
  if (withFile) {
    fs.mkdirSync(path.join(dir, "docs"));
    fs.writeFileSync(path.join(dir, "docs", "f01.png"), "x");
  }
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("renderFigure", () => {
  it("shows a dashed box with the id and alt text when the file is missing in development", () => {
    const html = renderFigure(attributes, {
      publicDir: tempPublic(false),
      production: false,
      source: "x.md",
    });
    expect(html).toContain("figure-missing");
    expect(html).toContain("figure-box");
    expect(html).toContain("F-01");
    expect(html).toContain("A &lt;test&gt; picture");
    expect(html).toContain("aspect-ratio: 16 / 9");
    expect(html).not.toMatch(/\n\s*\n/);
  });

  it("renders nothing in production when the file is missing", () => {
    expect(
      renderFigure(attributes, {
        publicDir: tempPublic(false),
        production: true,
        source: "x.md",
      }),
    ).toBe("");
  });

  it("renders the image when the file exists", () => {
    const html = renderFigure(attributes, {
      publicDir: tempPublic(true),
      production: true,
      source: "x.md",
    });
    expect(html).toContain('<img src="/docs/f01.png"');
    expect(html).toContain("<figcaption>Caption text</figcaption>");
    expect(html).not.toContain("figure-missing");
    expect(html).not.toMatch(/\n\s*\n/);
  });

  it("rejects a bad ratio, a src with .. and a missing attribute", () => {
    const options = { publicDir: tempPublic(false), production: false, source: "x.md" };
    expect(() => renderFigure({ ...attributes, ratio: "wide" }, options)).toThrow(/ratio/);
    expect(() => renderFigure({ ...attributes, src: "/docs/../x.png" }, options)).toThrow(/src/);
    expect(() => renderFigure({ ...attributes, alt: "" }, options)).toThrow(/alt/);
  });
});

describe("replaceFigures", () => {
  it("replaces a tag that spans several lines", () => {
    const markdown = [
      "Before",
      "",
      '<Figure id="F-01" src="/docs/f01.png" ratio="16:9"',
      '  alt="Alt" caption="Cap" />',
      "",
      "After",
    ].join("\n");
    const html = replaceFigures(markdown, {
      publicDir: tempPublic(false),
      production: false,
      source: "x.md",
    });
    expect(html).not.toContain("<Figure");
    expect(html).toContain('id="fig-F-01"');
    expect(html).toContain("After");
  });
});
