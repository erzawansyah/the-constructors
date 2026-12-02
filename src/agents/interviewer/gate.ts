import type { LoadOptions } from "@/lib/config";
import { get } from "@/lib/config/get";
import { fillPlaceholders } from "@/lib/copy/interpolate";
import type { interviewBriefSchema } from "./brief-schema";
import { formatPurpose, type QuestionPurpose } from "./purpose";

type CreatorRole =
  (typeof interviewBriefSchema)["shape"]["creatorRole"]["_output"];

/**
 * Clinical_Gate_Question text and options (interviewer-agent design, "Gate question").
 * Uses `get("copy", key)` and `fillPlaceholders`; never `src/lib/copy/copy.ts`
 * (`server-only`, forbidden in the worker).
 *
 * Options are positional: first = proceed / accept, second = cancel / revise (D9).
 */
export type GateQuestion = {
  text: string;
  options: [string, string];
  purpose: string;
};

const GATE_PURPOSE: QuestionPurpose = { kind: "clinical_gate" };

/** Returns the unfilled wording of the gate question. Throws ConfigError when the key is null. */
export function readGateWording(
  role: CreatorRole,
  config?: LoadOptions,
): string {
  return role === "scientist"
    ? get("copy", "clinical_warning.scientist.body", config)
    : get("copy", "clinical_warning.business.redirect_message", config);
}

/**
 * Builds the gate question. `constructName` is the Request_Text unchanged.
 * Business needs `alternativeConstruct` (`<name>: <description>`); Scientist ignores it.
 * `wording` may be the value already read by `readGateWording` so the key is read once.
 */
export function buildGateQuestion(input: {
  role: CreatorRole;
  constructName: string;
  alternativeConstruct?: string;
  wording?: string;
  config?: LoadOptions;
}): GateQuestion {
  const { role, constructName, alternativeConstruct, config } = input;
  const wording = input.wording ?? readGateWording(role, config);
  if (role === "scientist") {
    return {
      text: fillPlaceholders("clinical_warning.scientist.body", wording, {
        construct_name: constructName,
      }),
      options: [
        get("copy", "clinical_warning.scientist.proceed_button", config),
        get("copy", "clinical_warning.scientist.cancel_button", config),
      ],
      purpose: formatPurpose(GATE_PURPOSE),
    };
  }
  if (alternativeConstruct === undefined) {
    throw new Error(
      "Business gate question needs alternativeConstruct (<name>: <description>).",
    );
  }
  return {
    text: fillPlaceholders(
      "clinical_warning.business.redirect_message",
      wording,
      {
        construct_name: constructName,
        alternative_construct: alternativeConstruct,
      },
    ),
    options: [
      get("copy", "clinical_warning.business.accept_button", config),
      get("copy", "clinical_warning.business.revise_button", config),
    ],
    purpose: formatPurpose(GATE_PURPOSE),
  };
}
