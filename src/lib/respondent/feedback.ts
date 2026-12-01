/**
 * Pure result-page helpers (ui-shell design "Feedback tier selection",
 * "Placeholder filling rules", Properties 3 and 10; Requirements 9.6-9.8,
 * 9.10, 9.11, 9.15, 9.17-9.19).
 *
 * No config or copy import: the tier boundaries arrive as parameters read by
 * the caller through the config loader, and the templates arrive as raw copy
 * strings. No boundary or text has a fallback here.
 */

import { fillPlaceholders } from "@/lib/copy/interpolate";

/** The JSON object returned by `public.respondent_feedback` (Feedback_Function). */
export type Feedback = {
  /** Total_Response_Count N, including the respondent's own response. */
  total_response_count: number;
  /** Comparison_Count N - 1. */
  comparison_count: number;
  /** Integer Percentile_Rank 0..100 per dimension, or null. */
  percentiles: Record<string, number> | null;
  /** The Share_Token passed in is a Usable_Link. */
  share_token_usable: boolean;
  /** The scale's catalog token when it is a Usable_Link, else null. */
  catalog_link_token: string | null;
};

export type FeedbackTier = 1 | 2 | 3;

/** Raw copy templates, unfilled, as stored under their copy keys. */
export type ResultTemplates = {
  /** `feedback.tier1` */
  tier1: string;
  /** `feedback.tier2`, with `{count}` */
  tier2: string;
  /** `feedback.tier3`, with `{count}` */
  tier3: string;
  /** `respondent.norms_progress_template`, with `{count}` and `{target}` */
  normsProgress: string;
};

export type ResultTexts = {
  tier: FeedbackTier;
  tierText: string;
  normsLabel: string;
};

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got ${value}.`);
  }
}

function assertBoundaries(tier2Min: number, tier3Min: number): void {
  assertNonNegativeInteger("feedback_tiers.tier2_min", tier2Min);
  assertNonNegativeInteger("feedback_tiers.tier3_min", tier3Min);
  if (tier2Min > tier3Min) {
    throw new Error(
      `feedback_tiers.tier2_min (${tier2Min}) must not exceed feedback_tiers.tier3_min (${tier3Min}).`,
    );
  }
}

/**
 * Feedback_Tier by the Glossary: tier 1 below `tier2Min`, tier 2 in
 * `[tier2Min, tier3Min)`, tier 3 at or above `tier3Min`.
 *
 * Throws when a count or boundary is not a non-negative integer, or when
 * `tier2Min > tier3Min`.
 */
export function selectFeedbackTier(
  comparisonCount: number,
  tier2Min: number,
  tier3Min: number,
): FeedbackTier {
  assertNonNegativeInteger("comparison_count", comparisonCount);
  assertBoundaries(tier2Min, tier3Min);
  if (comparisonCount < tier2Min) {
    return 1;
  }
  if (comparisonCount < tier3Min) {
    return 2;
  }
  return 3;
}

/**
 * The tier text and the Norms_Progress_Bar label for one feedback result.
 *
 * - Tier 2 and 3 texts get `{count}` = Comparison_Count (N - 1).
 * - The tier 1 text is used unfilled (a placeholder in it is an error).
 * - The norms label gets `{count}` = Total_Response_Count (N) and
 *   `{target}` = `tier3Min` (the Norms_Target).
 *
 * Throws when `comparison_count` is not `total_response_count - 1`.
 */
export function buildResultTexts(
  feedback: Feedback,
  tier2Min: number,
  tier3Min: number,
  templates: ResultTemplates,
): ResultTexts {
  const total = feedback.total_response_count;
  const comparison = feedback.comparison_count;
  assertNonNegativeInteger("total_response_count", total);
  if (comparison !== total - 1) {
    throw new Error(
      `comparison_count (${comparison}) must equal total_response_count - 1 (${total - 1}).`,
    );
  }

  const tier = selectFeedbackTier(comparison, tier2Min, tier3Min);
  let tierText: string;
  if (tier === 1) {
    tierText = fillPlaceholders("feedback.tier1", templates.tier1);
  } else if (tier === 2) {
    tierText = fillPlaceholders("feedback.tier2", templates.tier2, {
      count: comparison,
    });
  } else {
    tierText = fillPlaceholders("feedback.tier3", templates.tier3, {
      count: comparison,
    });
  }

  const normsLabel = fillPlaceholders(
    "respondent.norms_progress_template",
    templates.normsProgress,
    { count: total, target: tier3Min },
  );

  return { tier, tierText, normsLabel };
}

/**
 * The token the Share_Scale_Control uses: the respondent's own Share_Token
 * when it is a Usable_Link, else the catalog link token, else null (control
 * hidden).
 */
export function chooseShareToken(
  feedback: Pick<Feedback, "share_token_usable" | "catalog_link_token">,
  ownToken: string,
): string | null {
  if (feedback.share_token_usable) {
    return ownToken;
  }
  if (feedback.catalog_link_token !== null) {
    return feedback.catalog_link_token;
  }
  return null;
}
