"use client";

import { useActionState, useState } from "react";

import { FieldError } from "@/components/atoms/FieldError";
import { PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";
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
    <form action={formAction} data-slot="publish-form" className="flex min-w-0 flex-col gap-4">
      <input type="hidden" name="scale_id" value={scaleId} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <p className="m-0 text-[15px]">{policySentence}</p>
      {role === "business" ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-[13.5px] font-[650]">{hideResults.legend}</legend>
          <label className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-full bg-card px-[18px] text-[15px] font-semibold shadow-[inset_0_0_0_1.5px_var(--input)] has-[:checked]:bg-[color-mix(in_oklch,var(--accent-mark)_10%,var(--card))] has-[:checked]:shadow-[inset_0_0_0_2.5px_var(--foreground)] has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
            <input type="radio" name="hide_results" value="shown" defaultChecked className="size-[18px] accent-primary" />
            {hideResults.shown}
          </label>
          <label className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-full bg-card px-[18px] text-[15px] font-semibold shadow-[inset_0_0_0_1.5px_var(--input)] has-[:checked]:bg-[color-mix(in_oklch,var(--accent-mark)_10%,var(--card))] has-[:checked]:shadow-[inset_0_0_0_2.5px_var(--foreground)] has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
            <input type="radio" name="hide_results" value="hidden" className="size-[18px] accent-primary" />
            {hideResults.hidden}
          </label>
        </fieldset>
      ) : null}
      <label className="flex min-h-11 items-start gap-2.5 text-[15px]">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        {confirmLabel}
      </label>
      <SubmitButton
        label={publishLabel}
        pending={pending}
        disabled={!confirmed}
        className={`${PILL_PRIMARY_CLASS} self-start disabled:opacity-45`}
      />
      <FieldError message={state.status === "error" ? errorTexts[state.code] : undefined} />
    </form>
  );
}
