/**
 * Copy schema placeholder refinements (ui-shell Requirement 1.14).
 *
 * The schema accepts the committed copy file and rejects a template field
 * that lacks one of its required placeholders, reporting the issue at that
 * field's path. Rejection fixtures replace one committed text with a
 * TEST ONLY text; nothing is written to `app-config/`.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { readCommittedConfigText } from "../../config/__tests__/fixtures";
import { copySchema } from "../../config/schemas/copy";

type Tree = Record<string, Record<string, unknown>>;

function committedCopy(): Tree {
  return YAML.parse(readCommittedConfigText("copy")) as Tree;
}

/** Returns committed data with `section.field` set to `value`. */
function withText(section: string, field: string, value: string): Tree {
  const data = committedCopy();
  const target = data[section];
  if (target === undefined) throw new Error(`fixture: section '${section}' missing`);
  target[field] = value;
  return data;
}

describe("copySchema placeholder refinements (1.14)", () => {
  it("accepts the committed copy-text.yaml", () => {
    const result = copySchema.safeParse(committedCopy());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it.each([
    ["informed_consent", "body", "TEST ONLY consent body without the policy token."],
    ["feedback", "tier2", "TEST ONLY compared with some people."],
    ["feedback", "tier3", "TEST ONLY compared with some people."],
    ["respondent", "norms_progress_template", "TEST ONLY {target} people so far."],
    ["respondent", "norms_progress_template", "TEST ONLY {count} people so far."],
  ] as const)("rejects %s.%s = %j", (section, field, value) => {
    const result = copySchema.safeParse(withText(section, field, value));
    expect(result.success).toBe(false);
    const paths = (result.error?.issues ?? []).map((i) => i.path.join("."));
    expect(paths).toEqual([`${section}.${field}`]);
  });
});
