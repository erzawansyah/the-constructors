import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");

describe("root layout source (FR-VIS-09, FR-VIS-10)", () => {
  it("imports the three families from next/font/google", () => {
    const m = /import \{([^}]*)\} from "next\/font\/google"/.exec(src);
    expect(m).not.toBeNull();
    for (const f of ["DM_Mono", "Fraunces", "Rethink_Sans"]) {
      expect(m![1]).toContain(f);
    }
  });

  it("declares the three font variables", () => {
    for (const v of [
      "--font-rethink",
      "--font-fraunces",
      "--font-dm-mono",
    ]) {
      expect(src).toContain(`"${v}"`);
    }
  });

  it("sets suppressHydrationWarning", () => {
    expect(src).toContain("suppressHydrationWarning");
  });

  it("uses dangerouslySetInnerHTML once, with THEME_SCRIPT", () => {
    expect(src.match(/dangerouslySetInnerHTML/g)).toHaveLength(1);
    expect(src).toContain("dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}");
  });

  it("no longer loads the old families", () => {
    for (const f of ["Hanken_Grotesk", "Bricolage_Grotesque", "Newsreader", "Geist"]) {
      expect(src).not.toContain(f);
    }
  });

  it("does not load Geist Sans", () => {
    expect(src).not.toMatch(/\bGeist\(/);
    expect(src).not.toMatch(/import \{[^}]*\bGeist\b[^}]*\}/);
  });
});
