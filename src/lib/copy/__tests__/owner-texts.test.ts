/**
 * Owner-written copy texts (ui-shell Requirement 1.13).
 *
 * Each Owner_Wording_Key in the committed `app-config/copy-text.yaml` must
 * equal, character for character, the text in requirements.md "Owner-written
 * copy texts". The literals below are copied from that table; a change to
 * either side fails this test. The committed file is only read.
 */
import { describe, expect, it } from "vitest";
import YAML from "yaml";
import { readCommittedConfigText } from "../../config/__tests__/fixtures";

/** Owner_Wording_Key -> owner text, from requirements.md "Owner-written copy texts". */
const OWNER_TEXTS: ReadonlyArray<readonly [string, string]> = [
  ["informed_consent.title", "Before you start"],
  [
    "informed_consent.body",
    "This questionnaire takes a few minutes. Taking part is voluntary, and you can stop at any time before you submit. Nothing is saved until you press Submit. We do not ask for your name or email. We store your answers, your scores and how long you took. {data_policy} Your result is for self-reflection only. It is not a diagnosis and says nothing about your health. Once you submit, we cannot find or delete your answers, because nothing links them to you. By continuing, you confirm that you are 18 or older and agree to take part.",
  ],
  [
    "consent.data_policy_research",
    "Your anonymous answers become part of a research dataset. The scientist who built this scale can see them, and they may be used to study and improve the questionnaire.",
  ],
  [
    "consent.data_policy_private",
    "Your anonymous answers are visible only to the organisation that created this questionnaire. They are not added to any research dataset.",
  ],
  ["consent.decline_closing", "No problem. Nothing was saved. You can close this page."],
  ["respondent.result_disclaimer", "Screening draft, not a diagnosis."],
  [
    "feedback.tier1",
    "These are your own answers. Not enough people have taken this scale yet to compare, so no comparison is shown.",
  ],
  [
    "feedback.tier2",
    "Compared with {count} people who took this scale so far. This comparison is provisional, not a norm: the group is small and is not a representative sample.",
  ],
  [
    "feedback.tier3",
    "Compared with {count} people who took this scale. This norm describes the people who chose to take it online, not the population as a whole.",
  ],
  [
    "respondent.norms_progress_template",
    "This scale is building its norm: {count} / {target} people so far.",
  ],
  [
    "respondent.share_label",
    "Share the scale. Every new person brings the comparison closer.",
  ],
  ["validity_ladder.draft", "Draft"],
  ["catalog.external_label", "Published scale"],
  [
    "pipeline_pending.body",
    "The committee is not connected yet. Building a new scale will be available soon.",
  ],
];

function valueAt(data: unknown, key: string): unknown {
  let node: unknown = data;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

describe("Owner_Wording_Keys in the committed copy-text.yaml (1.13)", () => {
  const committed: unknown = YAML.parse(readCommittedConfigText("copy"));

  it.each(OWNER_TEXTS)("%s equals the owner text exactly", (key, expected) => {
    expect(valueAt(committed, key)).toBe(expected);
  });
});
