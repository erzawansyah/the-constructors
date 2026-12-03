/**
 * Flag_Spec registry (item-pool design, "Flag registry"; FR-LANG-1).
 * The only file in `src/` that contains flag names.
 */
import { type Criterion } from "../decision/criterion";

export interface FlagSpec {
  /** Criterion.key and the template name suffix. */
  readonly decisionKey: string;
  /** YAML flag names answered by this decision. */
  readonly covers: readonly string[];
  readonly level: "item" | "dimension" | "scale";
  readonly answer: "boolean" | readonly [string, ...string[]];
  /** Which covered flags a non-uncertain answer raises. */
  readonly raisedBy: (answer: string | boolean) => readonly string[];
  /**
   * The one context block the decision receives besides its item block(s).
   * `construct`: framework definition (plus the item's dimension at item level).
   * `population`: the brief's target population.
   */
  readonly context:
    | "none"
    | "indicator"
    | "time_frame"
    | "construct"
    | "population";
  readonly supported: boolean;
}

function booleanSpec(
  decisionKey: string,
  level: FlagSpec["level"] = "item",
  context: FlagSpec["context"] = "none",
  supported = true,
): FlagSpec {
  return {
    decisionKey,
    covers: [decisionKey],
    level,
    answer: "boolean",
    raisedBy: (answer) => (answer === true ? [decisionKey] : []),
    context,
    supported,
  };
}

const NEGATION: FlagSpec = {
  decisionKey: "negation",
  covers: ["negation_multiple", "negation_single"],
  level: "item",
  answer: ["none", "single", "multiple"],
  raisedBy: (answer) =>
    answer === "single"
      ? ["negation_single"]
      : answer === "multiple"
        ? ["negation_multiple"]
        : [],
  context: "none",
  supported: true,
};

/** Order is the call order, defect keys first. */
export const FLAG_SPECS: readonly FlagSpec[] = [
  booleanSpec("double_barreled"),
  NEGATION,
  booleanSpec("ambiguous_reference"),
  booleanSpec("jargon", "item", "population"),
  booleanSpec("identity_bias"),
  booleanSpec("format_mismatch"),
  booleanSpec("direction", "item", "construct"),
  booleanSpec("absolute_term"),
  booleanSpec("endorsement_extreme", "item", "population"),
  booleanSpec("colloquial_or_dated"),
  booleanSpec("wordy"),
  booleanSpec("reading_load", "item", "population"),
  booleanSpec("negative_affect_term"),
  booleanSpec("evaluative_loading"),
  booleanSpec("affect_without_object"),
  booleanSpec("hypothetical"),
  booleanSpec("time_frame", "item", "time_frame"),
  booleanSpec("indicator_fit", "item", "indicator"),
  booleanSpec("surface_redundancy", "dimension"),
  booleanSpec("direction_mixed", "scale", "construct"),
  // Unsupported: no published item text is available (OD-IP-7).
  booleanSpec("published_item_similarity", "item", "none", false),
];

export type FlagKind = "defect" | "attribute";

export type ValidateActiveFlagsResult =
  | {
      readonly ok: true;
      readonly keys: readonly FlagSpec[];
      readonly kindOf: ReadonlyMap<string, FlagKind>;
    }
  | {
      readonly ok: false;
      readonly flag: string;
      readonly reason: "not_in_lists" | "no_spec" | "unsupported" | "duplicate";
    };

/**
 * Checks the active set against the two YAML lists and the registry.
 * Also checks that every name in the two lists has a spec (FR-LANG-8.3).
 * `kindOf` is built from the passed lists, never from the registry.
 */
export function validateActiveFlags(args: {
  active: readonly string[];
  defect: readonly string[];
  attribute: readonly string[];
}): ValidateActiveFlagsResult {
  const kindOf = new Map<string, FlagKind>();
  for (const [names, kind] of [
    [args.defect, "defect"],
    [args.attribute, "attribute"],
  ] as const) {
    for (const name of names) {
      if (kindOf.has(name)) return { ok: false, flag: name, reason: "duplicate" };
      kindOf.set(name, kind);
    }
  }

  const covered = new Set(FLAG_SPECS.flatMap((s) => s.covers));
  for (const name of kindOf.keys()) {
    if (!covered.has(name)) return { ok: false, flag: name, reason: "no_spec" };
  }

  const seen = new Set<string>();
  for (const name of args.active) {
    if (seen.has(name)) return { ok: false, flag: name, reason: "duplicate" };
    seen.add(name);
    if (!kindOf.has(name)) return { ok: false, flag: name, reason: "not_in_lists" };
    const spec = FLAG_SPECS.find((s) => s.covers.includes(name));
    if (spec === undefined) return { ok: false, flag: name, reason: "no_spec" };
    if (!spec.supported) return { ok: false, flag: name, reason: "unsupported" };
  }

  return {
    ok: true,
    keys: FLAG_SPECS.filter((s) => s.covers.some((c) => seen.has(c))),
    kindOf,
  };
}

/** The Criterion of one decision. `allowUncertain` is always true (FR-LANG-1.4). */
export function criterionFor(spec: FlagSpec, questionText: string): Criterion {
  return {
    key: spec.decisionKey,
    question: questionText,
    choices: spec.answer,
    allowUncertain: true,
  };
}

/** Decision keys, in registry (call) order, of the specs that cover at least one active flag. */
export function decisionKeysFor(activeFlags: readonly string[]): readonly string[] {
  const active = new Set(activeFlags);
  return FLAG_SPECS.filter((s) => s.covers.some((c) => active.has(c))).map(
    (s) => s.decisionKey,
  );
}
