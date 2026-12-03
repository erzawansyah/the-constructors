/**
 * Unit tests for the pure parts of the Framework_Revision and its store entry
 * (literature-agent Requirement 22). Fakes only; every value is TEST ONLY.
 */
import { describe, expect, it } from "vitest";
import type { DraftChoice } from "../brief-settled";
import {
  assignFrameworkIds,
  buildResolutionViews,
  needsFrameworkRevision,
} from "../framework-revision";
import { emptySearchCallIds } from "../grounding";
import type { TheoryResolution } from "../report";
import { MemoryResearchStore } from "../research-store";
import { cited, fakeCall, fakeWork } from "./fixtures";

const UUID = "00000000-0000-4000-8000-000000000001"; // TEST ONLY
const RUN = "00000000-0000-4000-8000-0000000000c1"; // TEST ONLY

function choice(
  id: string,
  field: DraftChoice["brief_field"],
  follows: number | null,
): DraftChoice {
  return {
    id,
    point: `TEST ONLY point ${id}`,
    brief_field: field,
    alternatives: [0, 1].map((i) => ({
      ...cited("w-1"),
      text: `TEST ONLY alternative ${i}`,
      follows_brief: follows === i,
    })),
  };
}
const creator = (alternativeIndex: number): TheoryResolution => ({
  by: "creator",
  alternativeIndex,
  interruptId: UUID,
});
const committeeByBrief = (alternativeIndex: number): TheoryResolution => ({
  by: "committee",
  alternativeIndex,
  decisionId: UUID,
  followedBrief: true,
  rationale: "TEST ONLY rationale",
});

describe("needsFrameworkRevision", () => {
  it("is false when every resolution follows the brief", () => {
    const choices = [choice("tc1", "time_frame", 0), choice("tc2", "context_of_use", 1)];
    const resolutions = new Map([
      ["tc1", creator(0)],
      ["tc2", committeeByBrief(1)],
    ]);
    expect(needsFrameworkRevision(choices, resolutions)).toBe(false);
  });
  it("is true when one resolution picks another alternative than the brief", () => {
    const choices = [choice("tc1", "intended_dimensions", 0)];
    expect(needsFrameworkRevision(choices, new Map([["tc1", creator(1)]]))).toBe(true);
  });
  it("is true for a choice without a brief_field, null or absent", () => {
    expect(
      needsFrameworkRevision([choice("tc1", null, null)], new Map([["tc1", creator(0)]])),
    ).toBe(true);
    const legacy: DraftChoice = {
      id: "tc1",
      point: "TEST ONLY",
      alternatives: [cited("w-1"), cited("w-1")],
    };
    expect(needsFrameworkRevision([legacy], new Map([["tc1", creator(0)]]))).toBe(true);
  });
  it("is false without theory choices", () => {
    expect(needsFrameworkRevision([], new Map())).toBe(false);
  });
  it("names a choice that has no resolution", () => {
    expect(() => needsFrameworkRevision([choice("tc1", null, null)], new Map())).toThrow(
      /tc1/,
    );
  });
});

describe("buildResolutionViews", () => {
  it("reports who decided, the chosen text and whether the brief was kept or changed", () => {
    const choices = [
      choice("tc1", "intended_dimensions", 0),
      choice("tc2", "time_frame", 1),
      choice("tc3", null, null),
    ];
    const views = buildResolutionViews(
      choices,
      new Map([
        ["tc1", creator(1)],
        ["tc2", committeeByBrief(1)],
        ["tc3", { by: "committee", alternativeIndex: 0, decisionId: UUID }],
      ]),
    );
    expect(views.map((v) => [v.choice_id, v.decided_by, v.brief_outcome])).toEqual([
      ["tc1", "creator", "changed"],
      ["tc2", "committee", "kept"],
      ["tc3", "committee", null],
    ]);
    expect(views[0]?.chosen.text).toBe("TEST ONLY alternative 1");
    expect(views[0]?.brief_alternative_text).toBe("TEST ONLY alternative 0");
    expect(views[1]?.followed_brief_by_code).toBe(true);
    expect(views[2]?.brief_alternative_text).toBeNull();
  });
});

describe("assignFrameworkIds", () => {
  it("assigns d<n> and d<n>.i<m> in order", () => {
    const stored = assignFrameworkIds({
      framework: {
        definition: cited("w-1"),
        dimensions: [1, 2].map((n) => ({
          name: `TEST ONLY ${n}`,
          definition: cited("w-1"),
          indicators: [{ description: cited("w-1") }, { description: cited("w-2") }],
        })),
      },
      orbiting_constructs: [],
    });
    expect(stored.framework.dimensions.map((d) => d.id)).toEqual(["d1", "d2"]);
    expect(stored.framework.dimensions[1]?.indicators.map((i) => i.id)).toEqual([
      "d2.i1",
      "d2.i2",
    ]);
  });
});

describe("emptySearchCallIds", () => {
  it("lists ok search calls that returned no Works", () => {
    const record = {
      works: new Map([["w-1", fakeWork(1, { toolCallId: "t-2" })]]),
      toolCalls: new Map([
        ["t-1", fakeCall(1)],
        ["t-2", fakeCall(2, { workKeys: ["w-1"] })],
        ["t-3", fakeCall(3, { outcome: "error" })],
        ["t-4", fakeCall(4, { tool: "crossref_lookup_doi" })],
      ]),
    };
    expect(emptySearchCallIds(record)).toEqual(["t-1"]);
  });
});

describe("MemoryResearchStore framework revision entry", () => {
  const revision = assignFrameworkIds({
    framework: {
      definition: cited("w-1"),
      dimensions: [
        {
          name: "TEST ONLY",
          definition: cited("w-1"),
          indicators: [{ description: cited("w-1") }],
        },
      ],
    },
    orbiting_constructs: [],
  });
  it("round-trips and a second save is a no-op", async () => {
    const store = new MemoryResearchStore();
    expect((await store.load(RUN)).frameworkRevision).toBeNull();
    await store.saveFrameworkRevision(RUN, null, revision, 1);
    await store.saveFrameworkRevision(RUN, null, revision, 2);
    const record = await store.load(RUN);
    expect(record.frameworkRevision).toEqual(revision);
    expect(record.entries).toHaveLength(1);
  });
});
