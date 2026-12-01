/**
 * Chooses the data-policy description key for the consent body's
 * `{data_policy}` placeholder (ui-shell design "Placeholder filling rules",
 * Requirement 7.4).
 *
 * Pure: no `server-only` guard and no config import at runtime (the import
 * below is type-only and erased). The caller reads the returned key through
 * `copy()`.
 */
import type { CopyKeyPath } from "./copy";

/**
 * The two data-policy description keys, drawn from the copy schema so a
 * renamed key fails typecheck.
 */
export type ConsentPolicyKey = Extract<
  CopyKeyPath,
  "consent.data_policy_research" | "consent.data_policy_private"
>;

/**
 * Returns `consent.data_policy_research` for `research` and
 * `consent.data_policy_private` for `private`. Throws an `Error` naming the
 * received value for anything else; there is no default policy.
 */
export function consentPolicyKey(dataPolicy: unknown): ConsentPolicyKey {
  if (dataPolicy === "research") {
    return "consent.data_policy_research";
  }
  if (dataPolicy === "private") {
    return "consent.data_policy_private";
  }
  throw new Error(
    `Unknown data_policy ${JSON.stringify(dataPolicy)}: expected "research" or "private".`,
  );
}
