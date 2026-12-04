/**
 * zod schema for `app-config/copy-text.yaml` (design "app-config/copy-text.yaml").
 *
 * The two open-question texts (clinical warning body, business redirect
 * message) are owner decisions (PRD §14 #6) and accept a Null_Value through
 * `emptyToNull`. Every other text is a required non-empty string; the consent
 * body is owner-written (ui-shell spec) and is a required template.
 *
 * Refinements (Requirement 7.11; ui-shell Requirement 1.14):
 * - every `placeholders` entry matches `^\{[a-z_]+\}$`;
 * - `errors.config_null` and `errors.page_config` contain `{key}`;
 * - `errors.config_invalid` contains `{key}` and `{reason}`;
 * - each `template(...)` field contains the placeholders it lists.
 *
 * Every section is a `z.strictObject`, so unknown keys are rejected
 * (Requirement 8.4).
 */
import { z } from "zod";
import { emptyToNull, openTemplate } from "./fields";

const PLACEHOLDER_PATTERN = /^\{[a-z_]+\}$/;

/** Required non-empty string (labels, buttons, statements). */
function text() {
  return z.string().min(1, { error: "must be a non-empty string" });
}

/** Owner-decided text: `null`, absent or `""` until the owner approves wording. */
function openText() {
  return emptyToNull(
    z.string().min(1, { error: "must be a non-empty string" }),
  );
}

/** List of placeholder tokens such as `{construct_name}`. */
function placeholderList() {
  return z.array(
    z.string().regex(PLACEHOLDER_PATTERN, {
      error: "must be a placeholder of the form {lower_snake_case}",
    }),
  );
}

/** Non-empty string that contains each of the given placeholders. */
function template(...required: readonly string[]) {
  return text().refine((s) => required.every((p) => s.includes(p)), {
    error: `must contain the placeholder(s) ${required.join(", ")}`,
  });
}

export const copySchema = z.strictObject({
  informed_consent: z.strictObject({
    title: text(),
    body: template("{data_policy}"),
    agree_button: text(),
    decline_button: text(),
    placeholders: placeholderList(),
  }),
  consent: z.strictObject({
    data_policy_research: text(),
    data_policy_private: text(),
    decline_closing: text(),
  }),
  clinical_warning: z.strictObject({
    scientist: z.strictObject({
      title: text(),
      body: openTemplate("{construct_name}"),
      proceed_button: text(),
      cancel_button: text(),
      placeholders: placeholderList(),
    }),
    business: z.strictObject({
      redirect_message: openTemplate(
        "{construct_name}",
        "{alternative_construct}",
      ),
      accept_button: text(),
      revise_button: text(),
      placeholders: placeholderList(),
    }),
  }),
  validity_ladder: z.strictObject({
    draft: text(),
    content_screening: text(),
    structural_screening: text(),
    technical_rehearsal: text(),
    human_data: text(),
    norms: text(),
    human_gate: text(),
    // visual-committee Tier B keys, null until the owner approves the text.
    heading: openText(),
    max_rung_note: openText(),
  }),
  badge: z.strictObject({
    rung_template: template("{rung}", "{label}"),
  }),
  screening_draft_disclaimer: text(),
  labels: z.strictObject({
    llm_content_screening: text(),
    structural_screening: text(),
    simulation: text(),
  }),
  statements: z.strictObject({
    llm_judges: text(),
    structural_screening: text(),
  }),
  result_phrasing: z.strictObject({
    allowed: z
      .array(text())
      .min(1, { error: "must be a list with at least one phrasing" }),
  }),
  business_disclaimer: text(),
  measure: z.strictObject({
    heading: text(),
    role_scientist: text(),
    role_business: text(),
    generate_button: text(),
    validation_empty: text(),
    restored_notice: text(),
    // visual-committee Tier B keys, null until the owner approves the text.
    tagline: openText(),
    role_desc_scientist: openText(),
    role_desc_business: openText(),
    // app-shell-design keys, approved by the owner (4 Dec 2026).
    eyebrow: text(),
    committee_note: text(),
  }),
  // Site chrome on every page: header, footer, theme toggle (app-shell-design,
  // approved by the owner 4 Dec 2026).
  site: z.strictObject({
    brand: text(),
    theme_toggle: text(),
    footer_license: text(),
    footer_source: text(),
    // Approved by the owner (5 Dec 2026): the app's not-found page.
    not_found_heading: text(),
    not_found_link: text(),
  }),
  auth: z.strictObject({
    email_label: text(),
    password_label: text(),
    sign_in_button: text(),
    sign_up_button: text(),
    sign_out_button: text(),
    error_generic: text(),
    sign_up_error: text(),
    to_sign_up_link: text(),
    to_sign_in_link: text(),
  }),
  catalog: z.strictObject({
    // visual-committee Tier B key, null until the owner approves the text.
    heading: openText(),
    external_label: text(),
    empty: text(),
    error: text(),
    response_count_template: template("{count}", "{target}"),
    search_label: openText(),
    search_placeholder: openText(),
    search_button: openText(),
    search_empty: openText(),
    citation_label: openText(),
    doi_label: openText(),
    license_label: openText(),
    // UI polish round 2, approved by the owner (4 Dec 2026): required text.
    citation_expand: text(),
    take_button: text(),
    license_status: z.strictObject({
      open: openText(),
      closed: openText(),
      unknown: openText(),
    }),
  }),
  respondent: z.strictObject({
    unavailable: text(),
    progress_template: template("{current}", "{total}"),
    next_button: text(),
    back_button: text(),
    submit_button: text(),
    submit_error: text(),
    result_disclaimer: text(),
    thank_you: text(),
    saved_error: text(),
    norms_progress_template: template("{count}", "{target}"),
    share_label: text(),
    share_confirm: text(),
    intro_template: openTemplate("{scale_name}", "{item_count}"),
    // Approved by the owner (5 Dec 2026): link after declining consent.
    decline_catalog_link: text(),
  }),
  feedback: z.strictObject({
    tier1: text(),
    tier2: template("{count}"),
    tier3: template("{count}"),
  }),
  dashboard: z.strictObject({
    status_draft: text(),
    status_published: text(),
    status_archived: text(),
    empty: text(),
    not_found: text(),
    scales_heading: text(),
    runs_heading: text(),
    runs_empty: text(),
    run_created_template: template("{date}"),
  }),
  share: z.strictObject({
    needs_published: text(),
    create_button: text(),
    create_error: text(),
    label_active: text(),
    label_inactive: text(),
    label_use_count: text(),
    label_expires: text(),
    label_max_uses: text(),
    label_not_set: text(),
  }),
  scale: z.strictObject({
    dimensions_heading: text(),
    items_heading: text(),
    response_count_label: text(),
    data_policy_research: text(),
    data_policy_private: text(),
    results_hidden: text(),
    results_shown: text(),
  }),
  errors: z.strictObject({
    config_null: template("{key}"),
    config_invalid: template("{key}", "{reason}"),
    page_config: template("{key}"),
  }),
  pipeline_run: z.strictObject({
    start_refused_active_limit: template("{limit}"),
    start_refused_too_long: template("{limit}"),
    start_error: text(),
    cancel_confirmed: text(),
    cancel_refused: text(),
    answer_refused_invalid_option: text(),
    answer_refused_not_awaiting: text(),
    answer_refused_too_long: openTemplate("{limit}"),
    answer_error: text(),
    failed_generic: text(),
    failed_stale: text(),
    failed_interview_incomplete: openText(),
    failed_literature_incomplete: openText(),
    failed_attempts: template("{stage}"),
    failed_config: template("{key}"),
    status_queued: text(),
    status_running: text(),
    status_awaiting_input: text(),
    status_succeeded: text(),
    status_failed: text(),
    status_cancelled: text(),
    stub_question: text(),
    stub_question_option_continue: text(),
    stub_run_notice: openText(),
    partial_stub_notice: openText(),
    early_end_existing_scale: openText(),
    failed_pool_too_large: openText(),
    failed_language_flag_invalid: openText(),
    // report-and-review FR-REP-05: Owner_Wording_Key, null until the owner writes it.
    failed_report_no_items: openText(),
  }),
  interview: z.strictObject({
    revise_request_question: openText(),
  }),
  literature: z.strictObject({
    existing_scale_question: openTemplate("{scale_list}"),
    license_status: z.strictObject({
      unknown: openText(),
    }),
    doi_unverified_label: openText(),
    option_use_existing_scale: openText(),
    option_build_new_scale: openText(),
    doi_verified_label: openText(),
    doi_missing_label: openText(),
    scale_list_item_template: openTemplate(
      "{scale_name}",
      "{citation}",
      "{doi}",
      "{doi_status}",
      "{license_status}",
    ),
  }),
  pool: z.strictObject({
    coverage_question: openTemplate(
      "{dimension_name}",
      "{active_count}",
      "{minimum}",
    ),
    merge_question: openTemplate("{dimension_name}"),
    committee_rationale: openTemplate(
      "{dimension_name}",
      "{active_count}",
      "{minimum}",
      "{choice}",
    ),
    option_rewrite: openText(),
    option_merge: openText(),
    option_drop: openText(),
    option_continue: openText(),
  }),
  language_flags: z.strictObject({
    double_barreled: openText(),
    negation_multiple: openText(),
    ambiguous_reference: openText(),
    jargon: openText(),
    identity_bias: openText(),
    format_mismatch: openText(),
    negation_single: openText(),
    direction: openText(),
    absolute_term: openText(),
    endorsement_extreme: openText(),
    colloquial_or_dated: openText(),
    wordy: openText(),
    reading_load: openText(),
    time_frame: openText(),
    negative_affect_term: openText(),
    evaluative_loading: openText(),
    affect_without_object: openText(),
    hypothetical: openText(),
    indicator_fit: openText(),
    surface_redundancy: openText(),
    direction_mixed: openText(),
    published_item_similarity: openText(),
  }),
  content_panel: z.strictObject({
    relevance_question: openText(),
    distinctiveness_question: openText(),
  }),
  // structural-and-rehearsal FR-SIM-33: Owner_Wording_Keys, null until the owner writes the wording.
  simulation: z.strictObject({
    band_low: openText(),
    band_mid: openText(),
    band_high: openText(),
  }),
  // report-and-review FR-REP-55: Owner_Wording_Keys and Drafted_Chrome_Keys, null until the owner approves the text.
  report: z.strictObject({
    heading: openText(),
    nav_draft: openText(),
    nav_dropped: openText(),
    nav_evidence: openText(),
    nav_log: openText(),
    nav_edits: openText(),
    section_framework: openText(),
    section_existing_scales: openText(),
    section_theory: openText(),
    section_items: openText(),
    section_reserve: openText(),
    section_dropped: openText(),
    section_panel: openText(),
    section_structural: openText(),
    section_rehearsal: openText(),
    section_decisions: openText(),
    section_questions: openText(),
    section_models: openText(),
    section_config: openText(),
    section_edits: openText(),
    label_ai_written: openText(),
    print_button: openText(),
    export_link: openText(),
    unavailable: openText(),
    back_to_run: openText(),
    not_computed: openText(),
    scale_note_label: openText(),
    followed_brief_label: openText(),
    framework_revised_note: openText(),
    no_existing_scales: openText(),
    no_dropped_items: openText(),
    rehearsal_skipped: openText(),
    no_edits: openText(),
    empty_search_note: openText(),
    table_item: openText(),
    table_text: openText(),
    table_dimension: openText(),
    table_indicator: openText(),
    table_feature: openText(),
    table_context: openText(),
    table_origin: openText(),
    table_versions: openText(),
    table_label: openText(),
    table_stage: openText(),
    table_reason: openText(),
    table_metrics: openText(),
    table_threshold: openText(),
    table_config_hash: openText(),
    table_i_cvi: openText(),
    table_kappa_star: openText(),
    table_n: openText(),
    table_a: openText(),
    table_uncertain: openText(),
    table_verdict: openText(),
    table_judge: openText(),
    table_vendor: openText(),
    table_model: openText(),
    table_flag: openText(),
    table_quote: openText(),
    table_method: openText(),
    table_score: openText(),
    table_related: openText(),
    table_prompt: openText(),
    table_prompt_version: openText(),
    table_temperature: openText(),
    table_calls: openText(),
    table_decision: openText(),
    table_rationale: openText(),
    table_question: openText(),
    table_answer: openText(),
    table_type: openText(),
    table_previous: openText(),
    table_new: openText(),
    table_time: openText(),
    table_loading: openText(),
    table_planted: openText(),
    table_estimated: openText(),
    table_difference: openText(),
    table_file: openText(),
    table_hash: openText(),
    // Approved by the owner (5 Dec 2026): report page link to the scale page.
    scale_page_link: text(),
  }),
  // report-and-review FR-REV-27: Owner_Wording_Keys and Drafted_Chrome_Keys, null until the owner approves the text.
  review: z.strictObject({
    policy_confirm: openText(),
    dimension_minimum_warning: openTemplate(
      "{dimension}",
      "{count}",
      "{minimum}",
    ),
    tier_note: openText(),
    heading: openText(),
    edit_button: openText(),
    save_button: openText(),
    cancel_button: openText(),
    delete_button: openText(),
    delete_confirm: openText(),
    edited_label: openText(),
    added_label: openText(),
    rename_label: openText(),
    publish_heading: openText(),
    publish_button: openText(),
    report_link: openText(),
    reserve_heading: openText(),
    add_reserve_button: openText(),
    error_save: openText(),
    error_conflict: openText(),
    error_edit_empty: openText(),
    error_edit_too_long: openText(),
    error_rename_empty: openText(),
    error_rename_too_long: openText(),
    error_publish_empty: openText(),
    error_publish_dimension_empty: openText(),
    error_publish_run_not_succeeded: openText(),
    error_publish_not_confirmed: openText(),
    error_reserve: openText(),
  }),
  run_page: z.strictObject({
    heading: text(),
    stages_heading: text(),
    current_step_label: text(),
    attempt_status: z.strictObject({
      not_started: text(),
      running: text(),
      succeeded: text(),
      failed: text(),
      asked: text(),
      ended_early: text(),
      looped_back: text(),
      abandoned: text(),
      cancelled: text(),
    }),
    question_heading: text(),
    answer_options_label: text(),
    answer_text_label: text(),
    answer_submit_button: text(),
    answer_empty: text(),
    answer_sent: text(),
    cancel_button: text(),
    cancel_confirm_prompt: text(),
    cancel_confirm_yes: text(),
    cancel_confirm_no: text(),
    poll_error: text(),
    not_found: text(),
    // report-and-review FR-REP-55: Drafted_Chrome_Key, null until the owner approves the text.
    report_link: openText(),
    early_end_heading: text(),
    early_end_stage_template: template("{stage}"),
    failure_config_file_template: template("{file}"),
    back_to_dashboard: text(),
    answered_label: text(),
    preparing_next_question: text(),
    brief_heading: text(),
    brief_construct_label: text(),
    brief_construct_definition_label: text(),
    brief_target_population_label: text(),
    brief_intended_dimensions_label: text(),
    brief_time_frame_label: text(),
    brief_context_of_use_label: text(),
    brief_classification_label: text(),
    brief_classification_clinical: text(),
    brief_classification_non_clinical: text(),
    // visual-committee Tier B keys, null until the owner approves the text.
    step_progress_template: openTemplate("{n}", "{total}"),
    minutes_heading: openText(),
    cancelled_stage_template: openTemplate("{stage}"),
    // UI polish round 2, approved by the owner (4 Dec 2026): required template.
    steps_not_started_template: template("{n}"),
  }),
  nav: z.strictObject({
    dashboard_link: text(),
    new_run_link: text(),
  }),
  stage_names: z.strictObject({
    interviewer: text(),
    literature: text(),
    item_writer: text(),
    language_reviewer: text(),
    content_panel: text(),
    structural_screening: text(),
    simulation: text(),
    reporter: text(),
  }),
  committee: z.strictObject({
    members: z.strictObject({
      interviewer: z.strictObject({ name: openText() }),
      literature: z.strictObject({ name: openText() }),
      item_writer: z.strictObject({ name: openText() }),
      language_reviewer: z.strictObject({ name: openText() }),
      content_panel: z.strictObject({ name: openText() }),
      structural_screening: z.strictObject({ name: openText() }),
      simulation: z.strictObject({ name: openText() }),
      reporter: z.strictObject({ name: openText() }),
    }),
  }),
});

export type CopyConfig = z.infer<typeof copySchema>;
