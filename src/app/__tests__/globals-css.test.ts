import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  contrast,
  mixOklab,
  parseOklch,
  type Lab,
} from "@/lib/visual/__tests__/oklch";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** Text between the `{` after `start` and its matching `}`. */
function block(source: string, start: string): string {
  const at = source.indexOf(start);
  if (at < 0) throw new Error(`Block "${start}" not found.`);
  const open = source.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) {
      return source.slice(open + 1, i);
    }
  }
  throw new Error(`Block "${start}" is not closed.`);
}

function variables(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out.set(m[1], m[2].replace(/\s+/g, " ").trim());
  }
  return out;
}

function topLevel(selector: string): string {
  const m = new RegExp(`(?:^|\\n)${selector.replace(".", "\\.")} \\{`).exec(css);
  if (m === null) throw new Error(`Selector ${selector} not found.`);
  return block(css.slice(m.index), selector);
}

const light = variables(topLevel(":root"));
const dark = variables(topLevel(".dark"));

const FR_VIS_01 = [
  "background",
  "foreground",
  "card",
  "muted",
  "muted-foreground",
  "border",
  "input",
  "ring",
  "primary",
  "primary-foreground",
  "accent-mark",
  "on-accent",
  "kept",
  "on-kept",
  "dropped",
  "on-dropped",
  "waiting",
  "waiting-ink",
  "ink-on-waiting",
  "seat-done",
  "shadow-card",
  "radius",
];

describe("tokens (FR-VIS-01)", () => {
  it.each(FR_VIS_01.filter((n) => n !== "radius"))("%s exists in both modes", (name) => {
    expect(light.has(`--${name}`)).toBe(true);
    expect(dark.has(`--${name}`)).toBe(true);
  });

  it("defines --radius in :root", () => {
    expect(light.has("--radius")).toBe(true);
  });
});

describe("theme mapping (FR-VIS-02, FR-VIS-03)", () => {
  const theme = block(css, "@theme {");
  const inline = block(css, "@theme inline {");

  it("keeps no static accent, kept, dropped or waiting colour", () => {
    for (const n of ["accent", "kept", "dropped", "waiting"]) {
      expect(theme).not.toContain(`--color-${n}:`);
    }
  });

  it.each([
    "accent-mark",
    "on-accent",
    "kept",
    "on-kept",
    "dropped",
    "on-dropped",
    "waiting",
    "waiting-ink",
    "ink-on-waiting",
    "seat-done",
  ])("maps --color-%s", (n) => {
    expect(inline).toContain(`--color-${n}: var(--${n});`);
  });

  it("maps the shadow and the neutral accent", () => {
    expect(inline).toContain("--shadow-card: var(--shadow-card);");
    expect(inline).toContain("--color-accent: var(--accent);");
  });
});

describe("print reset (FR-VIS-06)", () => {
  const print = variables(block(block(css, "@media print"), ":root.dark"));

  it("covers every FR-VIS-01 colour variable and equals :root", () => {
    for (const name of FR_VIS_01.filter((n) => n !== "radius")) {
      expect(print.has(`--${name}`)).toBe(true);
    }
    for (const [k, v] of print) expect(light.get(k)).toBe(v);
  });
});

type Spec = string | { tint: string; over: string; share: number };
const pairs: Array<[string, string, Spec, number]> = [
  ["P1", "foreground", "background", 4.5],
  ["P2", "foreground", "card", 4.5],
  ["P3", "muted-foreground", "background", 4.5],
  ["P4", "muted-foreground", "card", 4.5],
  ["P5", "primary-foreground", "primary", 4.5],
  ["P6", "accent-mark", "card", 4.5],
  ["P7", "accent-mark", "background", 4.5],
  ["P8", "foreground", { tint: "waiting", over: "card", share: 0.15 }, 4.5],
  ["P9", "ink-on-waiting", "waiting", 4.5],
  ["P10", "foreground", "muted", 4.5],
  ["P11", "foreground", { tint: "accent-mark", over: "card", share: 0.15 }, 4.5],
  ["P12", "on-accent", "accent-mark", 4.5],
  ["P13", "foreground", "seat-done", 4.5],
  ["P14", "dropped", "background", 4.5],
  ["P15", "kept", "background", 4.5],
  ["P16", "accent-mark", "card", 3],
  ["P17", "kept", "card", 3],
  ["P18", "dropped", "card", 3],
  ["P19", "waiting-ink", "card", 3],
  ["P20", "input", "card", 3],
  ["P21", "input", "background", 3],
  ["P22", "on-kept", "kept", 3],
  ["P23", "ink-on-waiting", "waiting", 3],
  ["P24", "on-dropped", "dropped", 4.5],
];

describe("contrast pairs (FR-VIS-07): thresholds only", () => {
  for (const [mode, vars] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    const colour = (n: string): Lab => {
      const v = vars.get(`--${n}`);
      if (v === undefined) throw new Error(`--${n} missing in ${mode}.`);
      return parseOklch(v);
    };
    it.each(pairs)(`${mode} %s %s on %s`, (_id, fg, bg, min) => {
      const back: Lab =
        typeof bg === "string"
          ? colour(bg)
          : mixOklab(colour(bg.tint), colour(bg.over), bg.share);
      const ratio = contrast(colour(fg), back);
      expect(
        ratio,
        `${_id} ${fg} on ${JSON.stringify(bg)} (${mode}) is ${ratio.toFixed(2)}, needs ${min}`,
      ).toBeGreaterThanOrEqual(min);
    });
  }
});

describe("motion (FR-VIS-08)", () => {
  const region = css.slice(
    css.indexOf("/* visual-committee: motion begin */"),
    css.indexOf("/* visual-committee: motion end */"),
  );
  const media = "@media (prefers-reduced-motion: no-preference)";

  it("has the region and the no-preference block", () => {
    expect(region.length).toBeGreaterThan(0);
    expect(region).toContain(media);
  });

  it("declares every animation and keyframes only inside the no-preference block", () => {
    const inner = block(region, media);
    const outside = region.replace(inner, "");
    expect(outside).not.toMatch(/animation/);
    expect(outside).not.toMatch(/@keyframes/);
    expect(inner).toMatch(/animation:/);
  });

  it("the base .seat-ring and .typing-dots i rules have no animation", () => {
    const outside = region.replace(block(region, media), "");
    expect(outside).toContain(".seat-ring");
    expect(outside).toContain(".typing-dots i");
  });
});
