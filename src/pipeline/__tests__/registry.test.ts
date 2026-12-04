/**
 * Unit tests for the Stage_Registry and the Stub_Stages (pipeline-skeleton
 * task 5.6). Reads the committed config files; never writes them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { parse } from "yaml";
import { describe, expect, it } from "vitest";

import { interviewBriefSchema } from "@/agents/interviewer/brief-schema";
import { itemWriterOutputSchema } from "@/agents/item-writer/schemas";
import { languageReviewOutputSchema } from "@/agents/language-reviewer/schemas";
import { literatureReportSchema } from "@/agents/literature/schemas";
import { reporterOutputSchema } from "@/agents/reporter/schemas";
import { getByPath } from "@/lib/config";

import type { StageContext } from "../outcomes";
import { STAGE_ORDER, STAGE_REGISTRY, type StageName } from "../registry";
import { initialResumeState } from "../resume-state";
import {
  endEarlyVariant,
  loopBackVariant,
  stubContentPanelVariant,
  stubInterviewerVariant,
  stubItemWriterVariant,
  stubLanguageReviewerVariant,
  stubLiteratureVariant,
  stubSimulationVariant,
  stubReporterVariant,
  stubStructuralScreeningVariant,
} from "../stages/test-variants";

const ROOT = process.cwd();

const EXPECTED_ORDER = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
];

/** The registry interviewer, literature, item_writer, language_reviewer and content_panel stages are real; tests that run them use the stub variants. */
function stageForRun(name: StageName) {
  if (name === "interviewer") return stubInterviewerVariant();
  if (name === "literature") return stubLiteratureVariant();
  if (name === "item_writer") return stubItemWriterVariant();
  if (name === "language_reviewer") return stubLanguageReviewerVariant();
  if (name === "content_panel") return stubContentPanelVariant();
  if (name === "structural_screening") return stubStructuralScreeningVariant();
  if (name === "simulation") return stubSimulationVariant();
  if (name === "reporter") return stubReporterVariant();
  return STAGE_REGISTRY[name];
}

function ctxFor(
  name: StageName,
  input: unknown,
  answer?: unknown,
): StageContext {
  return {
    runId: "00000000-0000-4000-8000-000000000000", // TEST ONLY
    creatorRole: "scientist",
    input,
    answer,
    resumeState: initialResumeState("TEST ONLY request", "scientist"),
  };
}

function stringValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringValues);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(stringValues);
  }
  return [];
}

/** Runs each stub in order, feeding each its predecessor's output. */
async function runChain() {
  const outputs = new Map<StageName, unknown>();
  let previous: unknown = {
    requestText: "TEST ONLY request",
    creatorRole: "scientist",
  };
  for (const name of STAGE_ORDER) {
    const stage = stageForRun(name);
    const input = stage.inputSchema.parse(previous);
    const outcome = await stage.run(
      ctxFor(
        name,
        input,
        name === "interviewer" ? "TEST ONLY answer" : undefined,
      ),
    );
    if (outcome.kind !== "completed")
      throw new Error(`${name} did not complete`);
    outputs.set(name, outcome.output);
    previous = outcome.output;
  }
  return outputs;
}

describe("Stage_Registry", () => {
  it("lists the eight Stage_Names in order", () => {
    expect([...STAGE_ORDER]).toEqual(EXPECTED_ORDER);
    expect(Object.keys(STAGE_REGISTRY).sort()).toEqual(
      [...EXPECTED_ORDER].sort(),
    );
  });

  it("maps each entry to its model key", () => {
    for (const name of STAGE_ORDER) {
      const expected =
        name === "simulation"
          ? "persona_simulator"
          : name === "structural_screening" ||
              name === "content_panel" ||
              name === "reporter"
            ? null
            : name;
      expect(STAGE_REGISTRY[name].name).toBe(name);
      expect(STAGE_REGISTRY[name].modelKey).toBe(expected);
    }
  });

  it("uses each Stage_Name as a section of psychometric-procedure.yaml", () => {
    const text = readFileSync(
      path.join(ROOT, "app-config", "psychometric-procedure.yaml"),
      "utf8",
    );
    const doc = parse(text) as Record<string, unknown>;
    // Stages that own a section of the committed file.
    const sectioned: Record<string, string> = {
      interviewer: "interview",
      literature: "literature",
      item_writer: "item_generation",
      language_reviewer: "language_review",
      content_panel: "content_panel",
      structural_screening: "structural_screening",
      simulation: "simulation",
    };
    for (const [stage, section] of Object.entries(sectioned)) {
      expect(STAGE_ORDER).toContain(stage);
      expect(Object.keys(doc), `${stage} -> ${section}`).toContain(section);
    }
  });
});

describe("Stub flags", () => {
  it("marks no stage as a stub; all eight are real stages (reporter since report-and-review 7.3)", () => {
    const real = [
      "interviewer",
      "literature",
      "item_writer",
      "language_reviewer",
      "content_panel",
      "structural_screening",
      "simulation",
      "reporter",
    ];
    for (const name of STAGE_ORDER) {
      expect(STAGE_REGISTRY[name].isStub, name).toBe(!real.includes(name));
    }
  });
});

describe("Real literature stage", () => {
  it("declares its contract", () => {
    const stage = STAGE_REGISTRY.literature;
    expect(stage.isStub).toBe(false);
    expect(stage.persistOutput).toBe(true);
    expect(stage.inputSchema).toBe(interviewBriefSchema);
    expect(stage.outputSchema).toBe(literatureReportSchema);
  });
});

describe("Real item_writer and language_reviewer stages", () => {
  it("declare their contracts", () => {
    expect(STAGE_REGISTRY.item_writer.isStub).toBe(false);
    expect(STAGE_REGISTRY.item_writer.inputSchema).toBe(literatureReportSchema);
    expect(STAGE_REGISTRY.language_reviewer.isStub).toBe(false);
    expect(STAGE_REGISTRY.language_reviewer.inputSchema).toBe(
      itemWriterOutputSchema,
    );
    expect(STAGE_REGISTRY.content_panel.isStub).toBe(false);
    expect(STAGE_REGISTRY.content_panel.inputSchema).toBe(
      languageReviewOutputSchema,
    );
    expect(STAGE_REGISTRY.structural_screening.isStub).toBe(false);
    expect(STAGE_REGISTRY.simulation.isStub).toBe(false);
    expect(STAGE_REGISTRY.reporter.isStub).toBe(false);
    expect(STAGE_REGISTRY.reporter.modelKey).toBeNull();
    expect(STAGE_REGISTRY.reporter.persistOutput).toBe(true);
    expect(STAGE_REGISTRY.reporter.outputSchema).toBe(reporterOutputSchema);
  });
});

describe("Stub_Stages", () => {
  it("passes each output through its own and the next slot's schema", async () => {
    const outputs = await runChain();
    STAGE_ORDER.forEach((name, i) => {
      const out = outputs.get(name);
      expect(stageForRun(name).outputSchema.safeParse(out).success).toBe(true);
      const next = STAGE_ORDER[i + 1];
      if (next) {
        expect(stageForRun(next).inputSchema.safeParse(out).success).toBe(true);
      }
    });
  });

  it("labels every string fixture value TEST ONLY", async () => {
    const outputs = await runChain();
    for (const [name, out] of outputs) {
      // The interviewer, literature, item_writer, language_reviewer and content_panel fixtures hold enum, id and nested report values that are not free text.
      if (
        name === "interviewer" ||
        name === "literature" ||
        name === "item_writer" ||
        name === "language_reviewer" ||
        name === "content_panel" ||
        name === "structural_screening" ||
        name === "simulation" ||
        name === "reporter"
      ) {
        continue;
      }
      const strings = stringValues(out);
      expect(strings.length, name).toBeGreaterThan(0);
      for (const s of strings) {
        // Stage names are identifiers; the label sits in the free-text values.
        if (s === name) continue;
        expect(s, name).toContain("TEST ONLY");
      }
    }
  });

  it("asks exactly once in the interviewer, then completes", async () => {
    const stage = stubInterviewerVariant();
    const input = {
      requestText: "TEST ONLY request",
      creatorRole: "scientist",
    };
    const first = await stage.run(ctxFor("interviewer", input));
    expect(first.kind).toBe("ask");
    if (first.kind === "ask") {
      expect(first.question.length).toBeGreaterThan(0);
      expect(first.options).toHaveLength(1);
    }
    const second = await stage.run(
      ctxFor("interviewer", input, "TEST ONLY answer"),
    );
    expect(second.kind).toBe("completed");
  });

  it("builds end_early and loop_back variants from a stub", async () => {
    const base = STAGE_REGISTRY.content_panel;
    const ended = await endEarlyVariant(base, {
      code: "test_only_code",
      stage: "content_panel",
      basis: {},
    }).run(ctxFor("content_panel", {}));
    expect(ended.kind).toBe("end_early");
    const looped = await loopBackVariant(base, "panel_revision").run(
      ctxFor("content_panel", {}),
    );
    expect(looped).toEqual({ kind: "loop_back", reason: "panel_revision" });
  });

  it("is imported by no file outside __tests__ (test-variants.ts)", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        if (
          entry === "node_modules" ||
          entry === ".next" ||
          entry === "__tests__"
        )
          continue;
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry)) {
          if (entry === "test-variants.ts") continue;
          if (readFileSync(full, "utf8").includes("test-variants")) {
            offenders.push(path.relative(ROOT, full));
          }
        }
      }
    };
    walk(path.join(ROOT, "src"));
    expect(offenders).toEqual([]);
  });
});

describe("copy-text stage_names", () => {
  it("has exactly the STAGE_ORDER keys, each resolving to text", () => {
    const doc = parse(
      readFileSync(path.join(ROOT, "app-config", "copy-text.yaml"), "utf8"),
    ) as { stage_names: Record<string, unknown> };
    expect(Object.keys(doc.stage_names)).toEqual([...STAGE_ORDER]);
    for (const name of STAGE_ORDER) {
      const text = getByPath("copy", `stage_names.${name}`);
      expect(typeof text).toBe("string");
      expect((text as string).length).toBeGreaterThan(0);
    }
  });
});
