import "server-only";
/**
 * Every resolved text and raw template the report page needs (report-and-review
 * task 8.1). Server only: it reads copy through `copy()` and raw templates
 * through `get("copy", ...)`. A null copy key throws a `ConfigError` naming it.
 * Client components never call this; the page passes the result down as props.
 */
import { get } from "@/lib/config";
import { copy, type CopyKeyPath } from "@/lib/copy/copy";

const TEXT_KEYS = [
  "heading",
  "nav_draft",
  "nav_dropped",
  "nav_evidence",
  "nav_log",
  "nav_edits",
  "section_framework",
  "section_existing_scales",
  "section_theory",
  "section_items",
  "section_reserve",
  "section_dropped",
  "section_panel",
  "section_structural",
  "section_rehearsal",
  "section_decisions",
  "section_questions",
  "section_models",
  "section_config",
  "section_edits",
  "label_ai_written",
  "print_button",
  "export_link",
  "unavailable",
  "back_to_run",
  "not_computed",
  "scale_note_label",
  "followed_brief_label",
  "framework_revised_note",
  "no_existing_scales",
  "no_dropped_items",
  "rehearsal_skipped",
  "no_edits",
  "empty_search_note",
  "scale_page_link",
] as const;

const TABLE_KEYS = [
  "item", "text", "dimension", "indicator", "feature", "context", "origin",
  "versions", "label", "stage", "reason", "metrics", "threshold", "config_hash",
  "i_cvi", "kappa_star", "n", "a", "uncertain", "verdict", "judge", "vendor",
  "model", "flag", "quote", "method", "score", "related", "prompt",
  "prompt_version", "temperature", "calls", "decision", "rationale", "question",
  "answer", "type", "previous", "new", "time", "loading", "planted",
  "estimated", "difference", "file", "hash",
] as const;

export type ReportTextKey = (typeof TEXT_KEYS)[number];
export type ReportTableKey = (typeof TABLE_KEYS)[number];

export interface ReportLabels {
  text: Readonly<Record<ReportTextKey, string>>;
  table: Readonly<Record<ReportTableKey, string>>;
  /** Raw `badge.rung_template`. */
  badgeTemplate: string;
  /** `validity_ladder.*` rung labels, rung 0 to 5. */
  rungLabels: readonly [string, string, string, string, string, string];
  humanGate: string;
  maxRungNote: string;
  ladderHeading: string;
  screeningDisclaimer: string;
  businessDisclaimer: string;
  llmContentScreening: string;
  structuralScreening: string;
  simulation: string;
  llmJudgesStatement: string;
  structuralStatement: string;
  /** `validity_ladder.technical_rehearsal`, shown in the rehearsal section. */
  rehearsalRung: string;
  doiVerified: string;
  doiUnverified: string;
  doiMissing: string;
  licenseUnknown: string;
}

export function reportLabels(): ReportLabels {
  const text = Object.fromEntries(
    TEXT_KEYS.map((k) => [k, copy(`report.${k}` as CopyKeyPath)]),
  ) as Record<ReportTextKey, string>;
  const table = Object.fromEntries(
    TABLE_KEYS.map((k) => [k, copy(`report.table_${k}` as CopyKeyPath)]),
  ) as Record<ReportTableKey, string>;
  return {
    text,
    table,
    badgeTemplate: get("copy", "badge.rung_template"),
    rungLabels: [
      copy("validity_ladder.draft"),
      copy("validity_ladder.content_screening"),
      copy("validity_ladder.structural_screening"),
      copy("validity_ladder.technical_rehearsal"),
      copy("validity_ladder.human_data"),
      copy("validity_ladder.norms"),
    ],
    humanGate: copy("validity_ladder.human_gate"),
    maxRungNote: copy("validity_ladder.max_rung_note"),
    ladderHeading: copy("validity_ladder.heading"),
    screeningDisclaimer: copy("screening_draft_disclaimer"),
    businessDisclaimer: copy("business_disclaimer"),
    llmContentScreening: copy("labels.llm_content_screening"),
    structuralScreening: copy("labels.structural_screening"),
    simulation: copy("labels.simulation"),
    llmJudgesStatement: copy("statements.llm_judges"),
    structuralStatement: copy("statements.structural_screening"),
    rehearsalRung: copy("validity_ladder.technical_rehearsal"),
    doiVerified: copy("literature.doi_verified_label"),
    doiUnverified: copy("literature.doi_unverified_label"),
    doiMissing: copy("literature.doi_missing_label"),
    licenseUnknown: copy("literature.license_status.unknown"),
  };
}
