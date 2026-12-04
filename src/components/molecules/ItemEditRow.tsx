"use client";

import { useActionState, useState } from "react";

import { FieldError } from "@/components/atoms/FieldError";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import { Button } from "@/components/ui/button";
import type { ReviewActionState, ReviewErrorCode } from "@/lib/review/state";
import { ItemLabelChip } from "./ItemLabelChip";

export type ReviewAction = (
  previous: ReviewActionState,
  formData: FormData,
) => Promise<ReviewActionState>;

export type ItemEditRowLabels = {
  /** `review.ai_label`. */
  ai: string;
  /** `review.edited_label` (changed after screening). */
  edited: string;
  /** `review.added_label`. */
  added: string;
  edit: string;
  save: string;
  cancel: string;
  delete: string;
  /** `review.delete_confirm`. */
  deleteConfirm: string;
  /** Accessible name of the text field. */
  textField: string;
};

export type ItemEditRowProps = {
  scaleId: string;
  /** The Concurrency_Token, exactly as read. */
  updatedAt: string;
  item: { id: string; text: string };
  isEdited: boolean;
  isAdded: boolean;
  maxItemChars: number;
  labels: ItemEditRowLabels;
  errorTexts: Readonly<Record<ReviewErrorCode, string>>;
  editAction: ReviewAction;
  deleteAction: ReviewAction;
};

const IDLE: ReviewActionState = { status: "idle" };

function errorText(
  state: ReviewActionState,
  texts: Readonly<Record<ReviewErrorCode, string>>,
): string | undefined {
  return state.status === "error" ? texts[state.code] : undefined;
}

/** One item of a draft: text, chips, edit form and a delete with a confirm step. */
export function ItemEditRow({
  scaleId,
  updatedAt,
  item,
  isEdited,
  isAdded,
  maxItemChars,
  labels,
  errorTexts,
  editAction,
  deleteAction,
}: ItemEditRowProps) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [editState, editFormAction, editPending] = useActionState(
    async (previous: ReviewActionState, formData: FormData) => {
      const next = await editAction(previous, formData);
      if (next.status === "ok") setEditing(false);
      return next;
    },
    IDLE,
  );
  const [deleteState, deleteFormAction, deletePending] = useActionState(
    async (previous: ReviewActionState, formData: FormData) => {
      const next = await deleteAction(previous, formData);
      if (next.status === "ok") setConfirming(false);
      return next;
    },
    IDLE,
  );

  const hidden = (
    <>
      <input type="hidden" name="scale_id" value={scaleId} />
      <input type="hidden" name="updated_at" value={updatedAt} />
      <input type="hidden" name="item_id" value={item.id} />
    </>
  );

  return (
    <div data-slot="item-edit-row" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <ItemLabelChip text={labels.ai} kind="ai" />
        {isEdited ? <ItemLabelChip text={labels.edited} kind="edited" /> : null}
        {isAdded ? <ItemLabelChip text={labels.added} kind="added" /> : null}
      </div>

      {editing ? (
        <form action={editFormAction} className="flex flex-col items-start gap-2">
          {hidden}
          <textarea
            name="text"
            defaultValue={item.text}
            aria-label={labels.textField}
            maxLength={maxItemChars}
            rows={3}
            className="w-full rounded-lg border border-border bg-background p-2 text-sm"
          />
          <div className="flex gap-2">
            <SubmitButton label={labels.save} pending={editPending} />
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              {labels.cancel}
            </Button>
          </div>
          <FieldError message={errorText(editState, errorTexts)} />
        </form>
      ) : (
        <p className="min-w-0 break-words text-sm">{item.text}</p>
      )}

      {editing ? null : confirming ? (
        <form action={deleteFormAction} className="flex flex-col items-start gap-2">
          {hidden}
          <p className="text-sm">{labels.deleteConfirm}</p>
          <div className="flex gap-2">
            <SubmitButton label={labels.delete} pending={deletePending} />
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              {labels.cancel}
            </Button>
          </div>
          <FieldError message={errorText(deleteState, errorTexts)} />
        </form>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            {labels.edit}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)}>
            {labels.delete}
          </Button>
        </div>
      )}
    </div>
  );
}
