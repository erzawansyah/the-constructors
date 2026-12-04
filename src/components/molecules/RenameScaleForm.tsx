"use client";

import { useActionState } from "react";

import { FieldError } from "@/components/atoms/FieldError";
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
  return (
    <form action={formAction} data-slot="rename-scale-form" className="flex flex-col items-start gap-2">
      <input type="hidden" name="scale_id" value={scaleId} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <input
        type="text"
        name="name"
        defaultValue={name}
        aria-label={fieldLabel}
        maxLength={maxNameChars}
        className="w-full rounded-lg border border-border bg-background p-2 text-sm"
      />
      <SubmitButton label={saveLabel} pending={pending} />
      <FieldError message={state.status === "error" ? errorTexts[state.code] : undefined} />
    </form>
  );
}
