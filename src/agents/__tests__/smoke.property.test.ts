// Feature: agent-foundation
/**
 * Property tests for the pure smoke helpers in `../smoke/plan.ts` (design
 * "Correctness Properties"). Property 16 (task 12.7) is the first block.
 * Properties 17 to 19 (tasks 12.8 to 12.10) are appended as further top-level
 * `describe` blocks and reuse `SEED`, `NUM_RUNS` and the helpers of the shared
 * section.
 *
 * Names verified against the installed fast-check 4.x: `fc.assert`,
 * `fc.property`, `fc.oneof`, `fc.tuple`, `fc.array`, `fc.nat`, `fc.constantFrom`.
 * Generators are based on `arbModelConfig` of config-structure
 * (`src/lib/config/__tests__/arbitraries.ts`).
 *
 * Fixture values are TEST ONLY and carry no configured meaning.
 * Seed: fixed at 20260101 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  ABSENT,
  arbModelConfig,
  setAtPath,
} from "../../lib/config/__tests__/arbitraries";
import {
  collectSmokePlan,
  EXIT_CODES,
  formatPairReport,
  pairOutcome,
  redactSecrets,
  selectExitCode,
  type DecisionOutcome,
  type PairReport,
  type SmokeConfigInput,
  type SmokePlan,
  type StructuredOutcome,
} from "../smoke/plan";

const SEED = 20260101; // TEST ONLY
const NUM_RUNS = 200; // TEST ONLY

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The generated raw config passes `modelSchema`, so it has the shape
 * `SmokeConfigInput` describes (fields may be null, absent or ""). The cast
 * goes through `unknown` because the generator is typed as a plain record.
 */
function asSmokeInput(config: Record<string, unknown>): SmokeConfigInput {
  return config as unknown as SmokeConfigInput;
}

// ---------------------------------------------------------------------------
// Property 16
// ---------------------------------------------------------------------------

const STAGE_KEYS_ORDER = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "persona_simulator",
  "reporter",
] as const; // independent copy of the file order (TEST ONLY reference)

const FIELD_NAMES = [
  "vendor",
  "model",
  "temperature",
  "max_tokens",
  "timeout_seconds",
] as const;

/** Small pools (TEST ONLY labels) so that (vendor, model) pairs repeat. */
const VENDOR_POOL = ["test-vendor-a", "test-vendor-b"] as const;
const MODEL_POOL = ["test-model-a", "test-model-b"] as const;

/** Upper bound of target records: six stages plus five judges. */
const MAX_RECORDS = 11;

interface Variation {
  readonly config: Record<string, unknown>;
  /** Per record: [vendor pool index, model pool index]. */
  readonly pairIndexes: readonly (readonly [number, number])[];
  /** Per record and field: 0 means "make this field a Null_Value". */
  readonly nullDice: readonly (readonly number[])[];
  /** Per record and field: which Null_Value form to write. */
  readonly nullForms: readonly (readonly number[])[];
}

const arbVariation: fc.Arbitrary<Variation> = fc.record({
  config: fc.oneof(
    arbModelConfig(), // mixed null fields
    arbModelConfig({ nulls: "none" }), // fully set, then thinned below
  ),
  pairIndexes: fc.array(
    fc.tuple(
      fc.nat({ max: VENDOR_POOL.length - 1 }),
      fc.nat({ max: MODEL_POOL.length - 1 }),
    ),
    { minLength: MAX_RECORDS, maxLength: MAX_RECORDS },
  ),
  nullDice: fc.array(
    fc.array(fc.nat({ max: 9 }), {
      minLength: FIELD_NAMES.length,
      maxLength: FIELD_NAMES.length,
    }),
    { minLength: MAX_RECORDS, maxLength: MAX_RECORDS },
  ),
  nullForms: fc.array(
    fc.array(fc.nat({ max: 2 }), {
      minLength: FIELD_NAMES.length,
      maxLength: FIELD_NAMES.length,
    }),
    { minLength: MAX_RECORDS, maxLength: MAX_RECORDS },
  ),
});

/** Target records of a raw config in plan order: stages, then judges. */
function targetRecords(
  config: Record<string, unknown>,
): Record<string, unknown>[] {
  const stages = config["stages"];
  if (!isRecord(stages)) throw new Error("generated config has no stages");
  const records: Record<string, unknown>[] = [];
  for (const key of STAGE_KEYS_ORDER) {
    const record = stages[key];
    if (!isRecord(record))
      throw new Error(`generated config lacks stage ${key}`);
    records.push(record);
  }
  const panel = stages["content_panel"];
  const judges = isRecord(panel) ? panel["judges"] : undefined;
  if (!Array.isArray(judges)) throw new Error("generated config has no judges");
  for (const judge of judges) {
    if (!isRecord(judge)) throw new Error("generated judge is not an object");
    records.push(judge);
  }
  return records;
}

/**
 * Applies the pools and the null thinning to a deep copy of the generated
 * config. Only vendor and model values that are already set are replaced, so
 * generated Null_Values stay Null_Values.
 */
function applyVariation(variation: Variation): Record<string, unknown> {
  const config = structuredClone(variation.config);
  targetRecords(config).forEach((record, r) => {
    const [vendorIndex, modelIndex] = variation.pairIndexes[r] ?? [0, 0];
    if (typeof record["vendor"] === "string" && record["vendor"] !== "") {
      record["vendor"] = VENDOR_POOL[vendorIndex];
    }
    if (typeof record["model"] === "string" && record["model"] !== "") {
      record["model"] = MODEL_POOL[modelIndex];
    }
    FIELD_NAMES.forEach((field, f) => {
      if ((variation.nullDice[r]?.[f] ?? 1) !== 0) return;
      const form = variation.nullForms[r]?.[f] ?? 0;
      if (form === 0) record[field] = null;
      else if (form === 1) record[field] = "";
      else delete record[field];
    });
  });
  return config;
}

function isNullValue(value: unknown): boolean {
  return value === null || value === undefined || value === "";
}

interface RefTarget {
  readonly label: string;
  readonly fields: Record<string, unknown>;
  readonly nullKeys: readonly string[];
}

interface RefPlan {
  readonly called: {
    label: string;
    vendor: string;
    model: string;
    covers: string[];
  }[];
  readonly skipped: { label: string; nullKeys: readonly string[] }[];
}

/** Reference implementation written from the property text, not from plan.ts. */
function referencePlan(config: Record<string, unknown>): RefPlan {
  const records = targetRecords(config);
  const stageRecords = records.slice(0, STAGE_KEYS_ORDER.length);
  const judgeRecords = records.slice(STAGE_KEYS_ORDER.length);

  const nullKeysIn = (
    record: Record<string, unknown>,
    prefix: string,
  ): string[] =>
    FIELD_NAMES.filter((field) => isNullValue(record[field])).map(
      (field) => `${prefix}.${field}`,
    );

  const judgeNullKeys = judgeRecords.flatMap((judge, i) =>
    nullKeysIn(judge, `stages.content_panel.judges.${i}`),
  );

  const targets: RefTarget[] = [
    ...stageRecords.map((record, i) => ({
      label: STAGE_KEYS_ORDER[i] as string,
      fields: record,
      nullKeys: nullKeysIn(record, `stages.${STAGE_KEYS_ORDER[i]}`),
    })),
    ...judgeRecords.map((judge) => ({
      label: `content_panel:${String(judge["id"])}`,
      fields: judge,
      nullKeys: judgeNullKeys,
    })),
  ];

  const called: RefPlan["called"] = [];
  const skipped: RefPlan["skipped"] = [];
  for (const target of targets) {
    if (target.nullKeys.length > 0) {
      skipped.push({ label: target.label, nullKeys: target.nullKeys });
      continue;
    }
    const vendor = String(target.fields["vendor"]);
    const model = String(target.fields["model"]);
    const first = called.find((c) => c.vendor === vendor && c.model === model);
    if (first === undefined) {
      called.push({ label: target.label, vendor, model, covers: [] });
    } else {
      first.covers.push(target.label);
    }
  }
  return { called, skipped };
}

function summarize(plan: SmokePlan): RefPlan {
  return {
    called: plan.called.map((c) => ({
      label: c.label,
      vendor: c.vendor,
      model: c.model,
      covers: [...c.covers],
    })),
    skipped: plan.skipped.map((s) => ({
      label: s.label,
      nullKeys: [...s.nullKeys],
    })),
  };
}

describe("Property 16: Smoke plan covers every target once", () => {
  /**
   * **Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.23**
   */
  it("matches the reference plan and lists every target exactly once", () => {
    fc.assert(
      fc.property(arbVariation, (variation) => {
        const config = applyVariation(variation);
        const plan = collectSmokePlan(asSmokeInput(config));
        const expected = referencePlan(config);

        // Called pairs are pairwise distinct.
        const pairKeys = plan.called.map((c) =>
          JSON.stringify([c.vendor, c.model]),
        );
        expect(new Set(pairKeys).size).toBe(pairKeys.length);

        // First fully configured target per pair, covers, skipped keys, order.
        expect(summarize(plan)).toEqual(expected);

        // Every target appears in exactly one of called, covered, skipped.
        const allLabels = [
          ...STAGE_KEYS_ORDER.map((k) => k as string),
          ...targetRecords(config)
            .slice(STAGE_KEYS_ORDER.length)
            .map((j) => `content_panel:${String(j["id"])}`),
        ];
        const seen = [
          ...plan.called.map((c) => c.label),
          ...plan.called.flatMap((c) => [...c.covers]),
          ...plan.skipped.map((s) => s.label),
        ];
        expect([...seen].sort()).toEqual([...allLabels].sort());
        expect(new Set(seen).size).toBe(seen.length);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("is independent of structured_output_attempts and never lists that key", () => {
    fc.assert(
      fc.property(
        arbVariation,
        fc.constantFrom<unknown>(null, "", ABSENT, 1),
        (variation, attempts) => {
          const base = applyVariation(variation);
          const withValue = setAtPath(base, "structured_output_attempts", 1);
          const withVariant = setAtPath(
            base,
            "structured_output_attempts",
            attempts,
          );
          const planA = collectSmokePlan(asSmokeInput(withValue));
          const planB = collectSmokePlan(asSmokeInput(withVariant));
          expect(planB).toEqual(planA);
          for (const skipped of planB.skipped) {
            expect(skipped.nullKeys).not.toContain(
              "structured_output_attempts",
            );
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 17
// ---------------------------------------------------------------------------

interface CalledPair {
  readonly decision: DecisionOutcome;
  readonly structured: StructuredOutcome;
}

const arbCalledPair: fc.Arbitrary<CalledPair> = fc.record({
  decision: fc.constantFrom<DecisionOutcome>("honored", "fallback", "failed"),
  structured: fc.constantFrom<StructuredOutcome>("ok", "failed"),
});

describe("Property 17: Exit code selection from probe outcomes", () => {
  // Feature: agent-foundation, Property 17: Exit code selection from probe outcomes
  /**
   * **Validates: Requirements 10.13, 10.14, 10.15, 10.21, 10.24**
   */
  it("returns nothingConfigured, pairFailed or allPassed from the pair outcomes", () => {
    fc.assert(
      fc.property(fc.array(arbCalledPair, { maxLength: 20 }), (pairs) => {
        const code = selectExitCode(
          pairs.map((p) => pairOutcome(p.decision, p.structured)),
        );
        const anyFailed = pairs.some(
          (p) => p.decision === "failed" || p.structured === "failed",
        );
        if (pairs.length === 0) {
          expect(code).toBe(EXIT_CODES.nothingConfigured);
        } else if (anyFailed) {
          expect(code).toBe(EXIT_CODES.pairFailed);
        } else {
          expect(code).toBe(EXIT_CODES.allPassed);
        }
        expect(code).not.toBe(EXIT_CODES.setupError);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("counts fallback with ok as success", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom<DecisionOutcome>("honored", "fallback"), {
          minLength: 1,
          maxLength: 10,
        }),
        (decisions) => {
          const code = selectExitCode(
            decisions.map((d) => pairOutcome(d, "ok")),
          );
          expect(code).toBe(EXIT_CODES.allPassed);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("keeps the exit codes distinct, with only allPassed equal to 0", () => {
    const {
      allPassed,
      pairFailed,
      nothingConfigured,
      envFileMissing,
      setupError,
    } = EXIT_CODES;
    expect(allPassed).toBe(0);
    const nonZero: number[] = [
      pairFailed,
      nothingConfigured,
      envFileMissing,
      setupError,
    ];
    expect(nonZero.every((c) => c !== 0)).toBe(true);
    expect(new Set([allPassed, ...nonZero]).size).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// Property 18
// ---------------------------------------------------------------------------

/** Secret values: non-empty, letters, digits, "-" and "_" only (TEST ONLY). */
const arbSecret: fc.Arbitrary<string> = fc.stringMatching(
  /^[A-Za-z0-9_-]{1,12}$/,
);

const arbSecrets: fc.Arbitrary<string[]> = fc.array(arbSecret, {
  maxLength: 5,
});

/** Free text pieces that may contain "*" and other characters. */
const arbTextPiece: fc.Arbitrary<string> = fc.string({ maxLength: 20 });

describe("Property 18: Redaction removes every key value", () => {
  // Feature: agent-foundation, Property 18: Redaction removes every key value
  /**
   * **Validates: Requirements 4.5, 10.11**
   */
  it("returns a text that contains none of the secret values", () => {
    fc.assert(
      fc.property(
        arbSecrets,
        fc.array(fc.oneof(arbTextPiece, arbSecret), { maxLength: 8 }),
        (secrets, pieces) => {
          // Secrets are also embedded in the text so that they occur.
          const text = pieces.join("");
          const embedded = [...pieces, ...secrets, ...pieces].join(" ");
          for (const input of [text, embedded]) {
            const redacted = redactSecrets(input, secrets);
            for (const secret of secrets) {
              expect(redacted.includes(secret)).toBe(false);
            }
          }
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("returns the text unchanged when it contains none of the secrets", () => {
    fc.assert(
      fc.property(arbSecrets, fc.string({ maxLength: 60 }), (secrets, text) => {
        fc.pre(secrets.every((secret) => !text.includes(secret)));
        expect(redactSecrets(text, secrets)).toBe(text);
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Property 19
// ---------------------------------------------------------------------------

/** Latencies in ms (TEST ONLY): whole numbers from the generator. */
const arbLatency: fc.Arbitrary<number> = fc.nat({ max: 100000 });

/** Labels and answers (TEST ONLY): non-empty strings. */
const arbLabel: fc.Arbitrary<string> = fc.stringMatching(/^[a-z0-9:_-]{1,16}$/);

/** Error texts: arbitrary strings, possibly multi-line or with "*". */
const arbErrorText: fc.Arbitrary<string> = fc.string({
  minLength: 1,
  maxLength: 40,
});

const arbPairReport: fc.Arbitrary<PairReport> = fc
  .record({
    targetLabel: arbLabel,
    vendor: arbLabel,
    model: arbLabel,
    covers: fc.array(arbLabel, { maxLength: 4 }),
    decisionOutcome: fc.constantFrom<DecisionOutcome>(
      "honored",
      "fallback",
      "failed",
    ),
    answer: arbLabel,
    decisionLatency: arbLatency,
    decisionError: arbErrorText,
    structuredOutcome: fc.constantFrom<StructuredOutcome>("ok", "failed"),
    structuredLatency: arbLatency,
    structuredError: arbErrorText,
  })
  .map((r): PairReport => {
    const decisionFailed = r.decisionOutcome === "failed";
    const structuredFailed = r.structuredOutcome === "failed";
    return {
      targetLabel: r.targetLabel,
      vendor: r.vendor,
      model: r.model,
      covers: r.covers,
      decision: {
        outcome: r.decisionOutcome,
        answer: decisionFailed ? null : r.answer,
        latencyMs: r.decisionLatency,
        error: decisionFailed ? r.decisionError : null,
      },
      structured: {
        outcome: r.structuredOutcome,
        latencyMs: r.structuredLatency,
        error: structuredFailed ? r.structuredError : null,
      },
    };
  });

describe("Property 19: Pair reports contain every required field", () => {
  // Feature: agent-foundation, Property 19: Pair reports contain every required field
  /**
   * **Validates: Requirements 10.9, 10.20**
   */
  it("contains target, outcomes, latencies, answer and every error text", () => {
    fc.assert(
      fc.property(arbPairReport, (report) => {
        const text = formatPairReport(report);
        expect(text).toContain(report.targetLabel);
        expect(text).toContain(report.vendor);
        expect(text).toContain(report.model);
        for (const covered of report.covers) expect(text).toContain(covered);
        expect(text).toContain(report.decision.outcome);
        expect(text).toContain(report.structured.outcome);
        expect(text).toContain(`${String(report.decision.latencyMs)} ms`);
        expect(text).toContain(`${String(report.structured.latencyMs)} ms`);
        if (report.decision.outcome !== "failed") {
          expect(report.decision.answer).not.toBeNull();
          expect(text).toContain(String(report.decision.answer));
        }
        if (report.decision.error !== null) {
          expect(text).toContain(report.decision.error);
        }
        if (report.structured.error !== null) {
          expect(text).toContain(report.structured.error);
        }
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });

  it("reports a build failure as both probes failed with the build error text", () => {
    fc.assert(
      fc.property(
        arbLabel,
        arbLabel,
        arbLabel,
        arbErrorText,
        (targetLabel, vendor, model, buildError) => {
          const text = formatPairReport({
            targetLabel,
            vendor,
            model,
            covers: [],
            decision: {
              outcome: "failed",
              answer: null,
              latencyMs: null,
              error: buildError,
            },
            structured: {
              outcome: "failed",
              latencyMs: null,
              error: buildError,
            },
          });
          expect(text).toContain(targetLabel);
          expect(text).toContain("decision: failed");
          expect(text).toContain("structured output: failed");
          expect(text).toContain(`decision error: ${buildError}`);
          expect(text).toContain(`structured output error: ${buildError}`);
        },
      ),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
