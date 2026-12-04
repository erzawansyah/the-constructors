import { describe, expect, it } from "vitest";

import {
  AGENT_COLORS,
  HAIR_GEOMETRY,
  HAIR_STYLES,
  PORTRAIT_VIEWBOX,
  paintFor,
  portraitParts,
} from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";

const STAGES = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
] as const satisfies readonly StageName[];

// Compile-time guard: fails typecheck when a StageName is missing from STAGES.
type MissingStage = Exclude<StageName, (typeof STAGES)[number]>;
const noMissingStage: MissingStage extends never ? true : false = true;

const HEX = /^#[0-9A-Fa-f]{6}$/;

describe("portrait geometry and agent colours", () => {
  it("has no stage without a portrait and colours", () => {
    expect(noMissingStage).toBe(true);
    expect(Object.keys(AGENT_COLORS).sort()).toEqual([...STAGES].sort());
    for (const stage of STAGES) {
      expect(portraitParts(stage).length).toBeGreaterThan(10);
    }
  });

  it("uses the 120 by 140 viewBox and a path for every part", () => {
    expect(PORTRAIT_VIEWBOX).toBe("0 0 120 140");
    for (const stage of STAGES) {
      for (const part of portraitParts(stage)) {
        expect(part.tag).toBe("path");
        expect(part.attrs.d).toMatch(/^M[\d\s.LhvZ-]+$/);
      }
    }
  });

  it("draws eight different portraits", () => {
    const drawings = STAGES.map((stage) =>
      JSON.stringify(
        portraitParts(stage).map((p) => [p.attrs, paintFor(stage, p.paint)]),
      ),
    );
    expect(new Set(drawings).size).toBe(STAGES.length);
    expect(new Set(STAGES.map((s) => AGENT_COLORS[s].color)).size).toBe(STAGES.length);
  });

  it("has valid hex colours for every stage", () => {
    for (const stage of STAGES) {
      const look = AGENT_COLORS[stage];
      for (const value of [look.color, look.tint, look.shirt, look.skin, look.hairColor]) {
        expect(value).toMatch(HEX);
      }
    }
  });

  it("keeps yellow for waiting: no member colour is yellow", () => {
    for (const stage of STAGES) {
      const hex = AGENT_COLORS[stage].color;
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const yellow = r > 200 && g > 190 && b < 120;
      expect(yellow).toBe(false);
    }
  });

  it("defines every hair style with at least one path, and glasses only where set", () => {
    for (const style of HAIR_STYLES) expect(HAIR_GEOMETRY[style].length).toBeGreaterThan(0);
    for (const stage of STAGES) {
      const hasGlasses = portraitParts(stage).some((p) => p.attrs.stroke !== undefined);
      expect(hasGlasses).toBe(AGENT_COLORS[stage].glasses);
    }
  });

  it("pins the owner's exact head and bob paths", () => {
    const d = portraitParts("interviewer").map((p) => p.attrs.d);
    expect(d).toContain("M40 40L48 24L66 20L80 32L82 56L74 74L60 82L46 74L38 58Z");
    expect(d).toContain("M36 64L36 32L48 16L72 14L86 30L84 64L78 56L78 34L60 26L44 34L44 56Z");
  });
});
