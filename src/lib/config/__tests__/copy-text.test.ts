/**
 * Copy text validation tests for the committed `app-config/copy-text.yaml`
 * (design "Testing Strategy", copy-text.test.ts; Requirements 7.3 to 7.11,
 * 14.11).
 *
 * The file is parsed and validated, and every string value is collected by
 * walking the parsed object recursively. Comments are not scanned. Owner-open
 * texts (`informed_consent.body`, `clinical_warning.*`) may be null now; once
 * the owner sets them they are strings and are scanned like every other value.
 *
 * Required labels are checked by presence (substring, case-insensitive), so
 * owner wording edits elsewhere in the file keep this test green.
 *
 * This file holds the single list of forbidden phrases and diagnostic terms
 * (see the `user-facing-copy` steering). Add new terms here and in the design.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { ConfigError } from "../errors";
import { parseConfigText } from "../parse";
import { readCommittedConfigText } from "./fixtures";

const COPY_PATH = path.resolve(process.cwd(), "app-config", "copy-text.yaml");

/** Forbidden evidence claims (Requirement 7.9). */
const FORBIDDEN_PHRASES: readonly string[] = [
  "content validity",
  "expert panel validation",
  "pilot study",
  "preliminary evidence",
  "factor structure",
];

/** "validation" is allowed only as "not validation" (Requirement 7.9). */
const VALIDATION_PATTERN = /(?<!\bnot )\bvalidation\b/i;

/** Diagnostic language and condition names (Requirement 7.10). */
const DIAGNOSTIC_TERMS: readonly string[] = [
  "high risk",
  "low risk",
  "at risk",
  "you have",
  "disorder",
  "diagnosed",
  "depression",
  "anxiety disorder",
  "ADHD",
  "PTSD",
];

/** "diagnosis" is allowed only as "not a diagnosis" (Requirement 16.1). */
const DIAGNOSIS_PATTERN = /(?<!\bnot a )\bdiagnosis\b/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termPattern(term: string): RegExp {
  return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i");
}

interface StringEntry {
  key: string;
  value: string;
}

/** Every string value in `node`, with its dotted key path. */
function collectStrings(node: unknown, prefix = ""): StringEntry[] {
  if (typeof node === "string") return [{ key: prefix, value: node }];
  if (Array.isArray(node)) {
    return node.flatMap((v, i) =>
      collectStrings(v, prefix ? `${prefix}.${i}` : String(i)),
    );
  }
  if (node !== null && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) =>
      collectStrings(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

function findMatches(
  entries: readonly StringEntry[],
  pattern: RegExp,
): StringEntry[] {
  return entries.filter((e) => pattern.test(e.value));
}

const copy = parseConfigText(
  "copy",
  readCommittedConfigText("copy"),
  COPY_PATH,
);
const strings = collectStrings(copy);

function containsText(text: string): boolean {
  const needle = text.toLowerCase();
  return strings.some((e) => e.value.toLowerCase().includes(needle));
}

describe("copy-text.yaml required labels and statements", () => {
  it("collects string values from the parsed file", () => {
    expect(strings.length).toBeGreaterThan(0);
  });

  it("has non-empty consent and clinical warning button labels (7.3)", () => {
    const buttons = [
      copy.informed_consent.agree_button,
      copy.informed_consent.decline_button,
      copy.clinical_warning.scientist.proceed_button,
      copy.clinical_warning.scientist.cancel_button,
      copy.clinical_warning.business.accept_button,
      copy.clinical_warning.business.revise_button,
    ];
    for (const b of buttons) {
      expect(typeof b).toBe("string");
      expect(b.trim()).not.toBe("");
    }
  });

  it("declares the consent and clinical warning placeholders (7.3)", () => {
    expect(copy.informed_consent.placeholders).toContain("{data_policy}");
    expect(copy.clinical_warning.scientist.placeholders).toContain(
      "{construct_name}",
    );
    expect(copy.clinical_warning.business.placeholders).toContain(
      "{construct_name}",
    );
    expect(copy.clinical_warning.business.placeholders).toContain(
      "{alternative_construct}",
    );
  });

  it.each([
    "Passed LLM content screening",
    "Passed structural semantic screening",
    "Passed technical rehearsal (smoke test)",
  ])("contains the validity ladder label %j (7.4)", (label) => {
    expect(containsText(label)).toBe(true);
  });

  it("has validity ladder labels for human data and norms (7.4)", () => {
    expect(copy.validity_ladder.human_data.toLowerCase()).toContain(
      "human data",
    );
    expect(copy.validity_ladder.norms.toLowerCase()).toContain("norm");
  });

  it("contains the allowed result phrasing (7.5)", () => {
    expect(
      copy.result_phrasing.allowed.some((p) => {
        const s = p.toLowerCase();
        return s.includes("{percentile}%") && s.includes("respondents so far");
      }),
    ).toBe(true);
  });

  it("contains the business disclaimer (7.5)", () => {
    expect(copy.business_disclaimer.toLowerCase()).toContain(
      "draft for review by a qualified professional",
    );
  });

  it("contains the simulation label (7.6)", () => {
    expect(
      containsText("technical rehearsal (smoke test) — not validation"),
    ).toBe(true);
  });

  it("contains the LLM judges statement (7.7)", () => {
    expect(
      containsText(
        "LLM judges were used for relevance and distinctiveness screening",
      ),
    ).toBe(true);
    expect(containsText("not independent human experts")).toBe(true);
  });

  it("contains the structural screening statement (7.8)", () => {
    expect(
      containsText("not equivalent to factor analysis of human responses"),
    ).toBe(true);
  });

  it("has error templates with the required placeholders (7.11)", () => {
    expect(copy.errors.config_null).toContain("{key}");
    expect(copy.errors.config_invalid).toContain("{key}");
    expect(copy.errors.config_invalid).toContain("{reason}");
  });
});

describe("copy-text.yaml forbidden and diagnostic language (7.9, 7.10, 14.11)", () => {
  it.each(FORBIDDEN_PHRASES)("contains no forbidden phrase %j", (phrase) => {
    expect(findMatches(strings, termPattern(phrase))).toEqual([]);
  });

  it('uses "validation" only as "not validation"', () => {
    expect(findMatches(strings, VALIDATION_PATTERN)).toEqual([]);
  });

  it.each(DIAGNOSTIC_TERMS)("contains no diagnostic term %j", (term) => {
    expect(findMatches(strings, termPattern(term))).toEqual([]);
  });

  it('uses "diagnosis" only as "not a diagnosis" (16.1)', () => {
    expect(findMatches(strings, DIAGNOSIS_PATTERN)).toEqual([]);
  });

  it('scanner flags "diagnosis" outside "not a diagnosis" and allows the negated disclaimers (16.2, 16.4)', () => {
    expect(DIAGNOSIS_PATTERN.test("diagnosis")).toBe(true);
    expect(DIAGNOSIS_PATTERN.test("Your diagnosis is ready")).toBe(true);
    expect(DIAGNOSIS_PATTERN.test("Screening draft, not a diagnosis.")).toBe(
      false,
    );

    const disclaimer = "This is not a validated or diagnostic instrument.";
    const entries = [{ key: "self_check", value: disclaimer }];
    for (const phrase of FORBIDDEN_PHRASES) {
      expect(findMatches(entries, termPattern(phrase))).toEqual([]);
    }
    expect(findMatches(entries, VALIDATION_PATTERN)).toEqual([]);
    for (const term of DIAGNOSTIC_TERMS) {
      expect(findMatches(entries, termPattern(term))).toEqual([]);
    }
    expect(findMatches(entries, DIAGNOSIS_PATTERN)).toEqual([]);
  });

  it("scanner flags violations and allows the approved simulation label", () => {
    expect(VALIDATION_PATTERN.test("Validation by simulation")).toBe(true);
    expect(VALIDATION_PATTERN.test("smoke test — not validation")).toBe(false);
    expect(termPattern("at risk").test("You are AT RISK of burnout")).toBe(
      true,
    );
    expect(termPattern("ADHD").test("ADHDx")).toBe(false);
    expect(collectStrings({ a: null, b: ["x", { c: "y" }] })).toEqual([
      { key: "b.0", value: "x" },
      { key: "b.1.c", value: "y" },
    ]);
  });
});

describe("literature copy keys (literature-agent Requirements 14.4, 14.5, 14.9)", () => {
  type LiteratureCopy = {
    literature: {
      existing_scale_question: unknown;
      license_status: { unknown: unknown };
      doi_unverified_label: unknown;
    };
    pipeline_run: { failed_literature_incomplete: unknown };
  };

  function parseText(text: string): LiteratureCopy {
    return parseConfigText("copy", text, COPY_PATH) as LiteratureCopy;
  }

  function catchError(fn: () => unknown): ConfigError {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      return error as ConfigError;
    }
    throw new Error("expected a ConfigError");
  }

  /** Replaces the whole line that starts with `linePrefix` (TEST ONLY wording). */
  function replaceLine(linePrefix: string, newLine: string): string {
    const lines = readCommittedConfigText("copy").split("\n");
    const index = lines.findIndex((line) => line.startsWith(linePrefix));
    expect(index, linePrefix).toBeGreaterThanOrEqual(0);
    lines[index] = newLine;
    return lines.join("\n");
  }

  it("the four Owner_Wording_Keys equal the owner's text in the committed file", () => {
    const doc = parseText(readCommittedConfigText("copy"));
    expect(doc.literature.existing_scale_question).toBe(
      "The committee found published scales that may already measure what you asked for:\n{scale_list}\nTheir licenses are unknown, so check them or contact the authors or publishers before use. Use an existing scale, or build a new one?",
    );
    expect(doc.literature.license_status.unknown).toBe("License unknown");
    expect(doc.literature.doi_unverified_label).toBe("DOI not verified");
    expect(doc.pipeline_run.failed_literature_incomplete).toBe(
      "The literature search did not finish within its step limit, so the run stopped. You can start a new run.",
    );
  });

  it("rejects existing_scale_question without {scale_list}, naming the key (TEST ONLY wording)", () => {
    const error = catchError(() =>
      parseText(
        replaceLine(
          "  existing_scale_question:",
          '  existing_scale_question: "TEST ONLY wording without the placeholder"',
        ),
      ),
    );
    expect(error.message).toContain("literature.existing_scale_question");
  });

  it("accepts existing_scale_question with {scale_list} (TEST ONLY wording)", () => {
    const doc = parseText(
      replaceLine(
        "  existing_scale_question:",
        '  existing_scale_question: "TEST ONLY {scale_list}"',
      ),
    );
    expect(doc.literature.existing_scale_question).toBe(
      "TEST ONLY {scale_list}",
    );
  });

  it.each([
    "{scale_name}",
    "{citation}",
    "{doi}",
    "{doi_status}",
    "{license_status}",
  ])(
    "rejects scale_list_item_template without %s, naming the key (TEST ONLY wording)",
    (missing) => {
      const all = [
        "{scale_name}",
        "{citation}",
        "{doi}",
        "{doi_status}",
        "{license_status}",
      ];
      const wording = all.filter((p) => p !== missing).join(" ");
      const error = catchError(() =>
        parseText(
          replaceLine(
            "  scale_list_item_template:",
            `  scale_list_item_template: "TEST ONLY ${wording}"`,
          ),
        ),
      );
      expect(error.message).toContain("literature.scale_list_item_template");
    },
  );
});

describe("item-pool copy keys (FR-ITEM-14.2, FR-ITEM-14.4, FR-LANG-7.3)", () => {
  type PoolCopy = {
    pool: Record<string, unknown>;
    language_flags: Record<string, unknown>;
  };

  const committedDoc = (): PoolCopy =>
    parseConfigText(
      "copy",
      readCommittedConfigText("copy"),
      COPY_PATH,
    ) as PoolCopy;

  const POOL_KEYS = [
    "coverage_question",
    "merge_question",
    "committee_rationale",
    "option_rewrite",
    "option_merge",
    "option_drop",
    "option_continue",
  ] as const;

  /** Committed copy text with the `coverage_question` line replaced (TEST ONLY wording). */
  function withCoverageQuestion(line: string): string {
    const lines = readCommittedConfigText("copy").split("\n");
    const index = lines.findIndex((l) => l.startsWith("  coverage_question:"));
    expect(index).toBeGreaterThanOrEqual(0);
    lines[index] = line;
    return lines.join("\n");
  }

  const POOL_VALUES: Record<(typeof POOL_KEYS)[number], string> = {
    coverage_question:
      'Only {active_count} usable items are left for "{dimension_name}", and the scale needs at least {minimum} to measure it. What should the committee do?',
    merge_question:
      'Which dimension should take over the items of "{dimension_name}"?',
    committee_rationale:
      '"{dimension_name}" kept {active_count} usable items, below the minimum of {minimum}. The committee chose: {choice}.',
    option_rewrite: "Write new items",
    option_merge: "Merge into another dimension",
    option_drop: "Drop this dimension",
    option_continue: "Continue with the items left",
  };

  it.each(POOL_KEYS)("pool.%s holds the owner-approved text", (key) => {
    const pool = committedDoc().pool;
    expect(Object.hasOwn(pool, key)).toBe(true);
    expect(pool[key]).toBe(POOL_VALUES[key]);
  });

  it("every language_flags key holds the owner-approved label", () => {
    const flags = committedDoc().language_flags;
    expect(flags).toEqual({
      double_barreled: "Asks two things at once",
      negation_multiple: "More than one negation",
      negation_single: "Contains a negation",
      ambiguous_reference: "Unclear reference",
      jargon: "Technical jargon",
      identity_bias: "May disadvantage a group",
      format_mismatch: "Does not fit the answer scale",
      direction: "Reverse-worded",
      absolute_term: "Absolute word (always, never)",
      endorsement_extreme: "Almost everyone would agree or disagree",
      colloquial_or_dated: "Slang or dated wording",
      wordy: "Too wordy",
      reading_load: "Hard to read",
      time_frame: "Outside the time frame",
      negative_affect_term: "Negative emotion word",
      evaluative_loading: "Loaded wording",
      affect_without_object: "Feeling without a clear target",
      hypothetical: "Hypothetical situation",
      indicator_fit: "Does not fit its indicator",
      surface_redundancy: "Near-duplicate wording in this dimension",
      direction_mixed: "Mix of positive and reverse wording",
      published_item_similarity: "Similar to a published item",
    });
  });

  it("language_flags keys equal the union of defect_flags and attribute_flags in the committed procedure file", () => {
    // Reads the list names only, never a threshold.
    const procedure = YAML.parse(readCommittedConfigText("procedure")) as {
      language_review: { defect_flags: string[]; attribute_flags: string[] };
    };
    const union = [
      ...procedure.language_review.defect_flags,
      ...procedure.language_review.attribute_flags,
    ];
    expect(Object.keys(committedDoc().language_flags).sort()).toEqual(
      [...union].sort(),
    );
  });

  it("rejects pool.coverage_question without a placeholder, naming the key (TEST ONLY wording)", () => {
    let thrown: unknown;
    try {
      parseConfigText(
        "copy",
        withCoverageQuestion(
          '  coverage_question: "TEST ONLY wording without the placeholder"',
        ),
        COPY_PATH,
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ConfigError);
    expect((thrown as ConfigError).message).toContain("pool.coverage_question");
  });

  it("accepts pool.coverage_question with every placeholder (TEST ONLY wording)", () => {
    const doc = parseConfigText(
      "copy",
      withCoverageQuestion(
        '  coverage_question: "TEST ONLY {dimension_name} {active_count} {minimum}"',
      ),
      COPY_PATH,
    ) as PoolCopy;
    expect(doc.pool.coverage_question).toBe(
      "TEST ONLY {dimension_name} {active_count} {minimum}",
    );
  });
});
