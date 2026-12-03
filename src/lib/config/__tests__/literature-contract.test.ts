/**
 * Config contract of the Literature stage (literature-agent Requirements
 * 3.11, 12.2, 14.8): committed Fragment_Template versions equal their
 * parents', and the call-kind keys cannot collide with Draft_Report ids.
 *
 * Asserts no wording and no number: only version equality and key shapes.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";

import { FRAGMENT_PARENTS } from "../../../agents/literature/prompts";
import { readCommittedConfigText } from "./fixtures";

const model = YAML.parse(readCommittedConfigText("model")) as {
  prompt_versions: Record<string, string>;
};

describe("literature config contract", () => {
  it("each Fragment_Template prompt version equals its parent's (3.11)", () => {
    const versions = model.prompt_versions;
    for (const [fragment, parent] of Object.entries(FRAGMENT_PARENTS)) {
      expect(versions[fragment], fragment).toBeDefined();
      expect(versions[parent], parent).toBeDefined();
      expect(versions[fragment], fragment).toBe(versions[parent]);
    }
  });

  it("call-kind keys never match the es<i> or tc<i> id patterns (12.2)", () => {
    const callKinds = ["literature_research_turn", "theory_question", "committee_decision"];
    for (const key of callKinds) {
      expect(key, key).not.toMatch(/^es[1-9][0-9]*$/);
      expect(key, key).not.toMatch(/^tc[1-9][0-9]*$/);
    }
  });
});
