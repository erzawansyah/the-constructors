/**
 * zod schema for `app-config/copy-text.yaml` (design "app-config/copy-text.yaml").
 *
 * The three open-question texts (consent body, clinical warning body, business
 * redirect message) are owner decisions (PRD §14 #6) and accept a Null_Value
 * through `emptyToNull`. Every other text is a required non-empty string.
 *
 * Refinements (Requirement 7.11):
 * - every `placeholders` entry matches `^\{[a-z_]+\}$`;
 * - `errors.config_null` contains `{key}`;
 * - `errors.config_invalid` contains `{key}` and `{reason}`.
 *
 * Every section is a `z.strictObject`, so unknown keys are rejected
 * (Requirement 8.4).
 */
import { z } from "zod";
import { emptyToNull } from "./fields";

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
    body: openText(),
    agree_button: text(),
    decline_button: text(),
    placeholders: placeholderList(),
  }),
  clinical_warning: z.strictObject({
    scientist: z.strictObject({
      title: text(),
      body: openText(),
      proceed_button: text(),
      cancel_button: text(),
      placeholders: placeholderList(),
    }),
    business: z.strictObject({
      redirect_message: openText(),
      accept_button: text(),
      revise_button: text(),
      placeholders: placeholderList(),
    }),
  }),
  validity_ladder: z.strictObject({
    content_screening: text(),
    structural_screening: text(),
    technical_rehearsal: text(),
    human_data: text(),
    norms: text(),
  }),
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
  errors: z.strictObject({
    config_null: template("{key}"),
    config_invalid: template("{key}", "{reason}"),
  }),
});

export type CopyConfig = z.infer<typeof copySchema>;
