/**
 * The single list of forbidden phrases and diagnostic terms (see the
 * `user-facing-copy` steering). Used by `copy-text.test.ts` and by the landing
 * site copy scan. Not a test file: it holds data and two small helpers.
 */

/** Forbidden evidence claims (Requirement 7.9). */
export const FORBIDDEN_PHRASES: readonly string[] = [
  "content validity",
  "expert panel validation",
  "pilot study",
  "preliminary evidence",
  "factor structure",
];

/** "validation" is allowed only as "not validation" (Requirement 7.9). */
export const VALIDATION_PATTERN = /(?<!\bnot )\bvalidation\b/i;

/** Diagnostic language and condition names (Requirement 7.10). */
export const DIAGNOSTIC_TERMS: readonly string[] = [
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
export const DIAGNOSIS_PATTERN = /(?<!\bnot a )\bdiagnosis\b/i;

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function termPattern(term: string): RegExp {
  return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i");
}
