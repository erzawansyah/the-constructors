import { describe, expect, it } from "vitest";

import {
  MONOGRAMS,
  SEAT_SHAPE_GEOMETRY,
  SEAT_SHAPES,
} from "@/lib/visual/seat-shapes";
import type { StageName } from "@/pipeline/registry";

const STAGES: readonly StageName[] = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
];

describe("seat shapes and monograms", () => {
  it("define exactly the stages in the list", () => {
    expect(Object.keys(SEAT_SHAPES).sort()).toEqual([...STAGES].sort());
    expect(Object.keys(MONOGRAMS).sort()).toEqual([...STAGES].sort());
  });

  it("use eight different shapes", () => {
    expect(new Set(Object.values(SEAT_SHAPES)).size).toBe(STAGES.length);
  });

  it("use eight different two-letter uppercase monograms", () => {
    const letters = Object.values(MONOGRAMS);
    expect(new Set(letters).size).toBe(STAGES.length);
    for (const m of letters) expect(m).toMatch(/^[A-Z]{2}$/);
  });

  it("have geometry for every stage", () => {
    for (const stage of STAGES) {
      expect(SEAT_SHAPE_GEOMETRY[SEAT_SHAPES[stage]]).toBeDefined();
    }
  });
});
