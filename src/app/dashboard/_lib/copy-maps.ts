import "server-only";

import type { ScaleStatus } from "@/components/atoms/StatusLabel";
import type { ValidityTier } from "@/components/molecules/validity-tier";
import { copy } from "@/lib/copy/copy";

/** `dashboard.status_*` texts keyed by status. */
export function statusLabels(): Record<ScaleStatus, string> {
  return {
    draft: copy("dashboard.status_draft"),
    published: copy("dashboard.status_published"),
    archived: copy("dashboard.status_archived"),
  };
}

/** Rung labels keyed by rung number (0 to 5). */
export function rungLabelEntries(): [ValidityTier, string][] {
  return [
    [0, copy("validity_ladder.draft")],
    [1, copy("validity_ladder.content_screening")],
    [2, copy("validity_ladder.structural_screening")],
    [3, copy("validity_ladder.technical_rehearsal")],
    [4, copy("validity_ladder.human_data")],
    [5, copy("validity_ladder.norms")],
  ];
}

/** Rung labels keyed by rung number as a string, for the Badge-size list. */
export function rungLabelsByString(): Record<string, string> {
  return Object.fromEntries(rungLabelEntries().map(([tier, label]) => [String(tier), label]));
}

/** Rung labels keyed by rung number, for the Full-size ladder. */
export function rungLabelsByTier(): Record<ValidityTier, string> {
  return Object.fromEntries(rungLabelEntries()) as Record<ValidityTier, string>;
}
