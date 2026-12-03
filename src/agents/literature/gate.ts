/**
 * Existing_Scale_Gate text and options (literature-agent design,
 * "Existing_Scale_Gate", Requirement 8). Pure apart from copy reads.
 *
 * Uses `get("copy", key)` and `fillPlaceholders`; never `src/lib/copy/copy.ts`
 * (`server-only`, forbidden in the worker). No model writes any part of the
 * gate. A null copy key propagates the `ConfigError` naming the key.
 */
import type { LoadOptions } from "@/lib/config";
import { get } from "@/lib/config/get";
import { fillPlaceholders } from "@/lib/copy/interpolate";
import { formatLiteraturePurpose } from "./purpose";
import type { Work } from "./schemas";
import { formatCitationText, type ExistingScaleEntry } from "./verification";

/** Every copy text the gate uses, read once before the first model call. */
export interface GateCopy {
  readonly question: string;
  readonly scaleListItemTemplate: string;
  readonly optionUseExistingScale: string;
  readonly optionBuildNewScale: string;
  readonly licenseStatusUnknown: string;
  readonly doiVerifiedLabel: string;
  readonly doiUnverifiedLabel: string;
  readonly doiMissingLabel: string;
}

/** One Matching_Scale with the facts the scale list shows. */
export interface GateMatch {
  readonly entry: ExistingScaleEntry;
  /** Normalized_DOI (or the tool's raw DOI), null without a DOI. */
  readonly doi: string | null;
  readonly doiStatus: "verified" | "unverified";
}

export interface ExistingScaleGate {
  readonly text: string;
  /** Positional: first = use existing scale, second = build new scale. */
  readonly options: [string, string];
  readonly purpose: string;
}

/** Reads every gate key. Throws `ConfigError` naming the first null key. */
export function readGateCopy(config?: LoadOptions): GateCopy {
  return {
    question: get("copy", "literature.existing_scale_question", config),
    scaleListItemTemplate: get(
      "copy",
      "literature.scale_list_item_template",
      config,
    ),
    optionUseExistingScale: get(
      "copy",
      "literature.option_use_existing_scale",
      config,
    ),
    optionBuildNewScale: get(
      "copy",
      "literature.option_build_new_scale",
      config,
    ),
    licenseStatusUnknown: get("copy", "literature.license_status.unknown", config),
    doiVerifiedLabel: get("copy", "literature.doi_verified_label", config),
    doiUnverifiedLabel: get("copy", "literature.doi_unverified_label", config),
    doiMissingLabel: get("copy", "literature.doi_missing_label", config),
  };
}

/**
 * Builds the gate for the Matching_Scales (already in entry order). Shows only
 * the given matches. `works` supplies each entry's Work for the citation text.
 */
export function buildExistingScaleGate(
  matches: readonly GateMatch[],
  works: ReadonlyMap<string, Work>,
  copy: GateCopy,
): ExistingScaleGate {
  const lines = matches.map((m) => {
    const work = works.get(m.entry.work_key);
    if (work === undefined) {
      throw new Error(
        `Existing_Scale_Gate: entry ${m.entry.id} names Work_Key "${m.entry.work_key}", which is not in the Research_Record.`,
      );
    }
    return fillPlaceholders(
      "literature.scale_list_item_template",
      copy.scaleListItemTemplate,
      {
        scale_name: m.entry.name,
        citation: formatCitationText(work),
        doi: m.doi ?? copy.doiMissingLabel,
        doi_status:
          m.doiStatus === "verified"
            ? copy.doiVerifiedLabel
            : copy.doiUnverifiedLabel,
        license_status: copy.licenseStatusUnknown,
      },
    );
  });
  return {
    text: fillPlaceholders(
      "literature.existing_scale_question",
      copy.question,
      { scale_list: lines.join("\n") },
    ),
    options: [copy.optionUseExistingScale, copy.optionBuildNewScale],
    purpose: formatLiteraturePurpose({ kind: "existing_scale_gate" }),
  };
}
