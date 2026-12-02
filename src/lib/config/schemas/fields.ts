/**
 * Field-category builders for the config schemas (design "schemas/fields.ts",
 * decisions D5, D12, D13).
 *
 * Every builder accepts `null`, an absent key and `""` (normalised to `null`),
 * because each of these means "the owner has not decided" (Requirement 10.7).
 * A Null_Value is valid at parse time; it becomes a ConfigError only when code
 * reads it. No builder supplies a default value.
 *
 * Rule messages are plain rule texts ("must be a positive integer"); parse.ts
 * inserts them into invalid_value messages. Type mismatches keep zod's
 * invalid_type issue, which parse.ts turns into "expected <type>".
 *
 * zod 4 rejects Infinity and NaN in z.number(), so YAML `.inf` and `.nan` fail
 * every numeric builder.
 *
 * Integer rules use a refinement instead of `.int()`: in zod 4 `.int()`
 * reports a non-integer as invalid_type (expected "int"), but a non-integer
 * number breaks a number rule and must surface as invalid_value.
 */
import { z } from "zod";

/** Converts `""` to `null`; passes every other input through unchanged. */
function emptyStringToNull(value: unknown): unknown {
  return value === "" ? null : value;
}

/**
 * Wraps a base schema so that `null`, absent and `""` are accepted and `""` is
 * normalised to `null` (design D5).
 *
 * The outer `.optional()` keeps the key optional inside `z.strictObject`: an
 * absent key short-circuits to `undefined` and is omitted from the output. A
 * present key runs the preprocess step, then `base.nullish()`.
 *
 * Output type: `z.output<T> | null | undefined`.
 */
export function emptyToNull<T extends z.ZodType>(base: T) {
  return z.preprocess(emptyStringToNull, base.nullish()).optional();
}

/** Finite number with 0 <= x <= 1 (panel thresholds, wTO and stability). */
export function unitInterval() {
  const rule = "must be a number between 0 and 1 (inclusive)";
  return emptyToNull(
    z.number().min(0, { error: rule }).max(1, { error: rule }),
  );
}

/** Any finite number (c/d thresholds until the formulas are verified, latent_trait_mean). */
export function unboundedNumber() {
  return emptyToNull(z.number());
}

/** Integer > 0 (counts, iterations, rounds, tier minimums, max_tokens, dimensions). */
export function positiveInt() {
  const rule = "must be a positive integer";
  return emptyToNull(
    z.number().gt(0, { error: rule }).refine(Number.isInteger, { error: rule }),
  );
}

/** Number > 0 (multipliers, timeout_seconds, latent_trait_sd). */
export function positiveNumber() {
  return emptyToNull(
    z.number().gt(0, { error: "must be a number greater than 0" }),
  );
}

/** Integer >= 0 (random_seed, sampling_seed). */
export function seed() {
  const rule = "must be an integer greater than or equal to 0";
  return emptyToNull(
    z
      .number()
      .gte(0, { error: rule })
      .refine(Number.isInteger, { error: rule }),
  );
}

/** Number with -1 <= x <= 1 (latent_factor_correlation, design D13). */
export function correlation() {
  const rule = "must be a number between -1 and 1 (inclusive)";
  return emptyToNull(
    z.number().min(-1, { error: rule }).max(1, { error: rule }),
  );
}

/** Number >= 0 (temperature, design D12). */
export function nonNegativeNumber() {
  return emptyToNull(
    z.number().gte(0, {
      error: "must be a number greater than or equal to 0",
    }),
  );
}

/** Non-empty string (method names, vendor, model, provider). */
export function methodName() {
  return emptyToNull(
    z.string().min(1, { error: "must be a non-empty string" }),
  );
}

/** Owner-written text: non-empty string, or a Null_Value until the owner writes it. */
export function ownerText() {
  return emptyToNull(
    z.string().min(1, { error: "must be a non-empty string" }),
  );
}

/**
 * Owner-written template: a Null_Value until the owner writes it. When set,
 * the string must contain every listed placeholder, so wording without one
 * fails at load and names the key.
 */
export function openTemplate(...required: readonly string[]) {
  return emptyToNull(
    z
      .string()
      .min(1, { error: "must be a non-empty string" })
      .refine((s) => required.every((p) => s.includes(p)), {
        error: `must contain the placeholder(s) ${required.join(", ")}`,
      }),
  );
}

/** Array of non-empty strings with at least one element (panel option lists). */
export function optionList() {
  return emptyToNull(
    z
      .array(z.string().min(1, { error: "must be a non-empty string" }))
      .min(1, { error: "must be a list with at least one option" }),
  );
}

/** Literal union of the given strings (for example uncertain_handling). */
export function enumOf<const T extends readonly [string, ...string[]]>(
  values: T,
) {
  return emptyToNull(
    z.enum(values, { error: `must be one of: ${values.join(", ")}` }),
  );
}
