// Pure builders for the respondent submission (ui-shell Requirements 8.7, 8.8).
// The shapes follow the `scales.items` and `scales.response_format` JSONB checked
// by the scale triggers, and the `submit_response(p_token, p_answers,
// p_completion_time, p_user_agent)` RPC in supabase/migrations/.

/** One entry of `scales.items`; only the fields the answers builder needs. */
export interface SubmissionItem {
  readonly id: string;
}

/** One entry of `scales.response_format.options`. */
export interface SubmissionOption {
  readonly value: number;
  readonly label: string;
}

/** The selected option value per item id, as held by the respondent runner. */
export type Selections = Readonly<Record<string, number | undefined>>;

/** The `p_answers` object: one numeric answer per item id. */
export type Answers = Record<string, number>;

/** Arguments of the `submit_response` RPC. */
export interface SubmitArgs {
  p_token: string;
  p_answers: Answers;
  p_completion_time: number;
  p_user_agent: null;
}

/**
 * Builds the answers object: one key per item id, each value one of the
 * response option values (Requirement 8.8). Throws when an item has no
 * selection or a selected value is not an option value.
 */
export function buildAnswers(
  items: readonly SubmissionItem[],
  selections: Selections,
  options: readonly SubmissionOption[],
): Answers {
  const optionValues = new Set(options.map((option) => option.value));
  // Object.fromEntries defines own keys, so an item id "__proto__" is kept.
  const entries: [string, number][] = items.map((item) => {
    const value = Object.hasOwn(selections, item.id)
      ? selections[item.id]
      : undefined;
    if (value === undefined) {
      throw new Error(`buildAnswers: item ${item.id} has no selected answer`);
    }
    if (!optionValues.has(value)) {
      throw new Error(
        `buildAnswers: item ${item.id} has value ${String(value)}, which is not a response option value`,
      );
    }
    return [item.id, value];
  });
  return Object.fromEntries(entries);
}

/**
 * Builds the `submit_response` arguments (Requirement 8.7). `p_user_agent` is
 * always null: the browser user agent is not read or sent, so the consent text
 * (which lists answers, scores and time taken) stays accurate.
 * `p_completion_time` is the elapsed time in whole seconds. Timestamps are
 * milliseconds; throws when `endedAt < startedAt` or a timestamp is not finite.
 */
export function buildSubmitArgs(
  token: string,
  answers: Answers,
  startedAt: number,
  endedAt: number,
): SubmitArgs {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) {
    throw new Error(
      `buildSubmitArgs: startedAt (${String(startedAt)}) and endedAt (${String(endedAt)}) must be finite timestamps in milliseconds`,
    );
  }
  if (endedAt < startedAt) {
    throw new Error(
      `buildSubmitArgs: endedAt (${endedAt}) is earlier than startedAt (${startedAt})`,
    );
  }
  return {
    p_token: token,
    p_answers: answers,
    p_completion_time: Math.floor((endedAt - startedAt) / 1000),
    p_user_agent: null,
  };
}
