"use client";

import { useActionState, useId } from "react";

import { FieldError } from "@/components/atoms/FieldError";
import { PILL_OUTLINE_CLASS } from "@/components/atoms/pill-classes";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import type { ReviewActionState, ReviewErrorCode } from "@/lib/review/state";
import type { ReviewAction } from "./ItemEditRow";

export type RenameScaleFormProps = {
  scaleId: string;
  /** The Concurrency_Token, exactly as read. */
  updatedAt: string;
  name: string;
  maxNameChars: number;
  /** Accessible name of the field. */
  fieldLabel: string;
  saveLabel: string;
  errorTexts: Readonly<Record<ReviewErrorCode, string>>;
  action: ReviewAction;
};

const IDLE: ReviewActionState = { status: "idle" };

/** One field and one button to rename the draft. */
export function RenameScaleForm({
  scaleId,
  updatedAt,
  name,
  maxNameChars,
  fieldLabel,
  saveLabel,
  errorTexts,
  action,
}: RenameScaleFormProps) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const inputId = useId();
  return (
    <form action={formAction} data-slot="rename-scale-form" className="flex min-w-0 flex-col gap-2">
      <input type="hidden" name="scale_id" value={scaleId} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <div className="flex min-w-0 flex-wrap items-end gap-2.5">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-1.5">
          <label htmlFor={inputId} className="text-[13.5px] font-[650]">
            {fieldLabel}
          </label>
          <input
            id={inputId}
            type="text"
            name="name"
            defaultValue={name}
            aria-label={fieldLabel}
            maxLength={maxNameChars}
            className="min-h-12 w-full min-w-0 rounded-full border-0 bg-card px-[18px] py-2 text-base text-foreground shadow-[inset_0_0_0_1.5px_var(--input)] outline-none focus-visible:shadow-[inset_0_0_0_2.5px_var(--accent-mark)]"
          />
        </div>
        <SubmitButton label={saveLabel} pending={pending} className={`${PILL_OUTLINE_CLASS} min-h-12`} />
      </div>
      <FieldError message={state.status === "error" ? errorTexts[state.code] : undefined} />
    </form>
  );
}
