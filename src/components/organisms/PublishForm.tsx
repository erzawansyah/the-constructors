"use client";

import { useActionState, useState } from "react";

import { FieldError } from "@/components/atoms/FieldError";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import type { ReviewAction } from "@/components/molecules/ItemEditRow";
import type { ReviewActionState, ReviewErrorCode } from "@/lib/review/state";

export type PublishFormProps = {
  scaleId: string;
  /** The Concurrency_Token, exactly as read. */
  updatedAt: string;
  /** Decides whether the hide-results control shows. The server derives the policy from the stored role. */
  role: "scientist" | "business";
  /** The data-policy sentence for this role. */
  policySentence: string;
  /** `review.policy_confirm`. */
  confirmLabel: string;
  publishLabel: string;
  /** Business only. */
  hideResults: { legend: string; shown: string; hidden: string };
  errorTexts: Readonly<Record<ReviewErrorCode, string>>;
  action: ReviewAction;
};

const IDLE: ReviewActionState = { status: "idle" };

/**
 * Publish form. It has no `data_policy` field: the action reads the role from the
 * stored scale. The button stays disabled until the confirmation box is ticked
 * (the server checks it again).
 */
export function PublishForm({
  scaleId,
  updatedAt,
  role,
  policySentence,
  confirmLabel,
  publishLabel,
  hideResults,
  errorTexts,
  action,
}: PublishFormProps) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <form action={formAction} data-slot="publish-form" className="flex min-w-0 flex-col items-start gap-3">
      <input type="hidden" name="scale_id" value={scaleId} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <p className="text-sm">{policySentence}</p>
      {role === "business" ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium">{hideResults.legend}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="hide_results" value="shown" defaultChecked />
            {hideResults.shown}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="hide_results" value="hidden" />
            {hideResults.hidden}
          </label>
        </fieldset>
      ) : null}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        {confirmLabel}
      </label>
      <SubmitButton label={publishLabel} pending={pending} disabled={!confirmed} />
      <FieldError message={state.status === "error" ? errorTexts[state.code] : undefined} />
    </form>
  );
}
