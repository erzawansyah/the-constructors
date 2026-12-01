// Feature: ui-shell, Property 10: Result texts use the right count
/**
 * Property 10 (Requirements 9.8, 9.10, 9.11, 9.15). For any feedback result
 * with total count N >= 1 (comparison count N - 1) and any decided
 * `tier2_min <= tier3_min`, `buildResultTexts` fills `{count}` of the tier-2
 * or tier-3 text with N - 1, fills `{count}` of
 * `respondent.norms_progress_template` with N and `{target}` with
 * `tier3_min`, and uses `feedback.tier1` unfilled when the tier is 1.
 *
 * Model: every template is kept as data (brace-free literal segments around
 * the placeholder tokens), so each expected string is built by concatenation
 * from the model and never by parsing the generated text. The expected tier
 * is computed here from the Glossary definition of Feedback_Tier, not by
 * calling `selectFeedbackTier`.
 *
 * Inputs are valid by construction: N >= 1, comparison_count = N - 1, both
 * boundaries non-negative integers with tier2Min <= tier3Min. The comparison
 * count is drawn either anywhere or right at a boundary (b - 1, b, b + 1), so
 * all three tiers and every boundary are exercised.
 *
 * Arbitrary names checked against the installed fast-check 4.11.0 type
 * definitions: `nat`, `integer`, `tuple`, `record`, `constant`, `constantFrom`,
 * `oneof`, `string`, `boolean`, `chain`, `assert`, `property`.
 *
 * Every template string and boundary value below is TEST ONLY; none is read
 * from or written to `app-config/`.
 *
 * Seed: fixed at 20260510 (TEST ONLY) so failures reproduce.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildResultTexts,
  type Feedback,
  type FeedbackTier,
  type ResultTemplates,
} from "../feedback";

const SEED = 20260510; // TEST ONLY
const NUM_RUNS = 300; // TEST ONLY
const MAX_BOUNDARY = 500; // TEST ONLY: generator range, not a threshold

/** Text with no brace, so it cannot create or break a placeholder token. */
const braceFree = fc
  .string({ maxLength: 20 })
  .map((s) => s.replace(/[{}]/g, ""));

/** One placeholder wrapped by literals: `${before}{name}${after}`. */
type OneSlot = { readonly before: string; readonly after: string };
const oneSlot: fc.Arbitrary<OneSlot> = fc.record({
  before: braceFree,
  after: braceFree,
});

/** `{count}` and `{target}` in either order with literals around them. */
type TwoSlots = {
  readonly a: string;
  readonly b: string;
  readonly c: string;
  readonly countFirst: boolean;
};
const twoSlots: fc.Arbitrary<TwoSlots> = fc.record({
  a: braceFree,
  b: braceFree,
  c: braceFree,
  countFirst: fc.boolean(),
});

type Model = {
  readonly tier2Min: number;
  readonly tier3Min: number;
  readonly total: number;
  readonly tier1: string; // TEST ONLY template, no placeholder
  readonly tier2: OneSlot; // TEST ONLY template parts
  readonly tier3: OneSlot; // TEST ONLY template parts
  readonly norms: TwoSlots; // TEST ONLY template parts
};

const boundaries = fc
  .tuple(fc.nat({ max: MAX_BOUNDARY }), fc.nat({ max: MAX_BOUNDARY }))
  .map(([x, y]) => ({ tier2Min: Math.min(x, y), tier3Min: Math.max(x, y) }));

const model: fc.Arbitrary<Model> = boundaries.chain(
  ({ tier2Min, tier3Min }) => {
    const nearBoundary = fc
      .tuple(fc.constantFrom(tier2Min, tier3Min), fc.integer({ min: -1, max: 1 }))
      .map(([b, d]) => Math.max(0, b + d));
    const comparison = fc.oneof(
      fc.nat({ max: MAX_BOUNDARY * 2 }),
      nearBoundary,
    );
    return fc.record({
      tier2Min: fc.constant(tier2Min),
      tier3Min: fc.constant(tier3Min),
      total: comparison.map((c) => c + 1),
      tier1: braceFree,
      tier2: oneSlot,
      tier3: oneSlot,
      norms: twoSlots,
    });
  },
);

function templatesOf(m: Model): ResultTemplates {
  const n = m.norms;
  return {
    tier1: m.tier1,
    tier2: `${m.tier2.before}{count}${m.tier2.after}`,
    tier3: `${m.tier3.before}{count}${m.tier3.after}`,
    normsProgress: n.countFirst
      ? `${n.a}{count}${n.b}{target}${n.c}`
      : `${n.a}{target}${n.b}{count}${n.c}`,
  };
}

function feedbackOf(m: Model): Feedback {
  return {
    total_response_count: m.total,
    comparison_count: m.total - 1,
    percentiles: null,
    share_token_usable: false,
    catalog_link_token: null,
  };
}

/** Feedback_Tier by the Glossary, computed independently of the code under test. */
function expectedTier(comparison: number, t2: number, t3: number): FeedbackTier {
  if (comparison >= t3) return 3;
  if (comparison >= t2) return 2;
  return 1;
}

function expectedTierText(m: Model, tier: FeedbackTier): string {
  const comparison = String(m.total - 1);
  if (tier === 1) return m.tier1;
  const slot = tier === 2 ? m.tier2 : m.tier3;
  return `${slot.before}${comparison}${slot.after}`;
}

function expectedNormsLabel(m: Model): string {
  const n = m.norms;
  const count = String(m.total);
  const target = String(m.tier3Min);
  return n.countFirst
    ? `${n.a}${count}${n.b}${target}${n.c}`
    : `${n.a}${target}${n.b}${count}${n.c}`;
}

describe("Feature: ui-shell, Property 10: Result texts use the right count", () => {
  it("fills tier texts with N - 1, the norms label with N and tier3_min, and leaves tier 1 unfilled", () => {
    fc.assert(
      fc.property(model, (m) => {
        const tier = expectedTier(m.total - 1, m.tier2Min, m.tier3Min);
        const result = buildResultTexts(
          feedbackOf(m),
          m.tier2Min,
          m.tier3Min,
          templatesOf(m),
        );
        expect(result.tier).toBe(tier);
        expect(result.tierText).toBe(expectedTierText(m, tier));
        expect(result.normsLabel).toBe(expectedNormsLabel(m));
      }),
      { seed: SEED, numRuns: NUM_RUNS },
    );
  });
});
