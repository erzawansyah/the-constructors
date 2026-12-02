/**
 * Config contract of the Interviewer (interviewer-agent Requirements 4.14,
 * 4.15, 11.7): the committed checklist, `BRIEF_CHECKLIST_IDS`, the Brief
 * schema and the completeness_criteria schema agree in ids and order.
 *
 * Asserts no wording and no number: only ids, order and version equality.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import {
  BRIEF_CHECKLIST_IDS,
  interviewBriefSchema,
} from "../../../agents/interviewer/brief-schema";
import { FRAGMENT_PARENTS } from "../../../agents/interviewer/prompts";
import { procedureSchema } from "../schemas/procedure";
import { readCommittedConfigText } from "./fixtures";

const procedure = YAML.parse(readCommittedConfigText("procedure")) as {
  interview: {
    checklist_items: string[];
    completeness_criteria?: Record<string, unknown>;
  };
};
const model = YAML.parse(readCommittedConfigText("model")) as {
  prompt_versions: Record<string, string>;
};

describe("interviewer config contract", () => {
  const ids = [...BRIEF_CHECKLIST_IDS];

  it("committed interview.checklist_items equals BRIEF_CHECKLIST_IDS in order (4.14)", () => {
    expect(procedure.interview.checklist_items).toEqual(ids);
  });

  it("Brief schema checklist keys equal BRIEF_CHECKLIST_IDS in order (4.14)", () => {
    expect(Object.keys(interviewBriefSchema.shape.checklist.shape)).toEqual(ids);
  });

  it("completeness_criteria schema keys equal BRIEF_CHECKLIST_IDS in order (4.14)", () => {
    const interview = procedureSchema.shape.interview;
    const criteria = interview.shape.completeness_criteria.unwrap();
    expect(Object.keys(criteria.shape)).toEqual(ids);
  });

  it("committed completeness_criteria keys equal the checklist ids (4.14)", () => {
    expect(Object.keys(procedure.interview.completeness_criteria ?? {})).toEqual(ids);
  });

  it("no Checklist id equals a call-kind key or clinical_classification (4.15)", () => {
    const reserved = [
      "interview_question",
      "nearby_construct",
      "interview_brief",
      "clinical_classification",
    ];
    for (const id of ids) expect(reserved).not.toContain(id);
  });

  it("each Fragment_Template prompt version equals its parent's (11.7)", () => {
    const versions = model.prompt_versions;
    for (const [fragment, parent] of Object.entries(FRAGMENT_PARENTS)) {
      expect(versions[fragment], fragment).toBeDefined();
      expect(versions[fragment], fragment).toBe(versions[parent]);
    }
  });
});
