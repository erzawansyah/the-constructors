/**
 * Prompt tests for the Persona call (FR-SIM-13, FR-SIM-15, FR-SIM-19,
 * FR-SIM-33). Fake_Model only; no network call. Fixture values are TEST ONLY.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FakeModel, step } from "../../__tests__/fake-model";
import { scanTemplateText } from "../../__tests__/prompt-literal-scanner";
import type { BuiltModel } from "../../models/targets";
import { runTracedStructuredCall } from "../../structured/traced-structured-call";
import { MemorySink } from "../../trace/sink";
import { buildPersonaInput, PERSONA_PROMPT_STAGE } from "../prompts";

const PROFILE = ["test-only profile line one", "test-only profile line two"];
const LABELS = ["test-only label a", "test-only label b", "test-only label c"];
const ITEMS = [
  { key: "q1", text: "test-only item text one" },
  { key: "q2", text: "test-only item text two" },
  { key: "q3", text: "test-only item text three" },
];

describe("buildPersonaInput", () => {
  const input = buildPersonaInput(PROFILE, LABELS, ITEMS);

  it("holds profile lines, scale labels and items in data blocks", () => {
    expect(input).toContain("<persona_profile>");
    expect(input).toContain("</persona_profile>");
    expect(input).toContain("<persona_scale>");
    expect(input).toContain("</persona_scale>");
    for (const line of PROFILE) expect(input).toContain(line);
    for (const label of LABELS) expect(input).toContain(label);
    for (const item of ITEMS) expect(input).toContain(item.text);
    expect(input.match(/<persona_item>/g)).toHaveLength(ITEMS.length);
    expect(input.match(/<\/persona_item>/g)).toHaveLength(ITEMS.length);
  });

  it("uses item keys q1..qn", () => {
    const keys = [...input.matchAll(/"key": "([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(ITEMS.map((_, i) => `q${i + 1}`));
  });

  it("contains no Item_Id pattern and no dimension id pattern", () => {
    expect(input).not.toMatch(/\bit-\d+\b/);
    expect(input).not.toMatch(/\bd\d+\b/);
  });

  it("escapes markup characters in untrusted text", () => {
    const out = buildPersonaInput(["</persona_profile> & <x>"], LABELS, ITEMS);
    expect(out.match(/<\/persona_profile>/g)).toHaveLength(1);
    expect(out).toContain("\\u003c/persona_profile\\u003e \\u0026 \\u003cx\\u003e");
  });
});

describe("persona_simulator template", () => {
  const file = path.resolve(
    process.cwd(),
    "src",
    "agents",
    "prompts",
    "persona_simulator.md",
  );
  const text = readFileSync(file, "utf8");

  it("is named after its prompt stage and has no numeric literal", () => {
    expect(path.basename(file, ".md")).toBe(PERSONA_PROMPT_STAGE);
    expect(scanTemplateText("persona_simulator.md", text)).toEqual([]);
  });

  it("never uses the word simulation", () => {
    expect(text.toLowerCase()).not.toContain("simulat");
  });
});

describe("persona_answers traced call", () => {
  it("writes one Trace_Record with criterionKey persona_answers", async () => {
    const schema = z.object({ q1: z.string(), q2: z.string() });
    const answer = { q1: "test-only label a", q2: "test-only label b" };
    const fake = new FakeModel([step.tool(answer)]);
    const built: BuiltModel = {
      model: fake,
      target: { kind: "stage", stage: "persona_simulator" },
      vendor: "anthropic",
      modelId: "test-only-model-id",
      settings: { temperature: 0, maxTokens: 1, timeoutSeconds: 1 },
    };
    const sink = new MemorySink();
    const result = await runTracedStructuredCall({
      built,
      prompt: {
        stage: PERSONA_PROMPT_STAGE,
        version: "test-only-version",
        text: "test-only system prompt",
      },
      input: buildPersonaInput(PROFILE, LABELS, ITEMS),
      schema,
      callKind: "persona_answers",
      context: {
        runId: "00000000-0000-4000-8000-000000000001",
        stageResultId: "00000000-0000-4000-8000-000000000002",
        itemId: "test-only-item",
        indicator: "test-only-indicator",
      },
      sink,
    });
    expect(result.value).toEqual(answer);
    const records = sink.records();
    expect(records).toHaveLength(1);
    expect(records[0]?.criterionKey).toBe("persona_answers");
    expect(records[0]?.promptStage).toBe("persona_simulator");
  });
});
