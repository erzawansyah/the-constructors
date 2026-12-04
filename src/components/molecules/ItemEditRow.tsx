"use client";

import { useActionState, useState } from "react";

import { FieldError } from "@/components/atoms/FieldError";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import {
  PILL_DANGER_CLASS,
  PILL_PRIMARY_CLASS,
  PILL_SMALL_MUTED_CLASS,
} from "@/components/atoms/pill-classes";
import { SubmitButton } from "@/components/atoms/SubmitButton";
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
  /** Row number in the scale, shown as a two-digit mono number; omitted when absent. */
  number?: number;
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
  number,
}: ItemEditRowProps) {
  const [editing, setEditing] = useState(false);
  const [length, setLength] = useState(item.text.length);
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

  const chips = (
    <div className="flex flex-wrap items-center gap-1.5">
      <ItemLabelChip text={labels.ai} kind="ai" />
      {isEdited ? <ItemLabelChip text={labels.edited} kind="edited" /> : null}
      {isAdded ? <ItemLabelChip text={labels.added} kind="added" /> : null}
    </div>
  );

  return (
    <div
      data-slot="item-edit-row"
      data-editing={editing ? "true" : undefined}
      className={
        "flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 px-[18px] py-4 min-[760px]:px-[22px] " +
        (editing ? "bg-[color-mix(in_oklch,var(--accent-mark)_6%,var(--card))]" : "")
      }
    >
      {number === undefined ? null : (
        <span data-slot="item-number" className="pt-0.5 text-[13px] text-muted-foreground">
          <MonoNumber value={String(number).padStart(2, "0")} />
        </span>
      )}
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-2">
        {editing ? (
          <form action={editFormAction} className="flex min-w-0 flex-col gap-2.5">
            {hidden}
            <textarea
              name="text"
              defaultValue={item.text}
              aria-label={labels.textField}
              maxLength={maxItemChars}
              rows={3}
              onChange={(event) => setLength(event.target.value.length)}
              className="w-full min-w-0 rounded-[18px] border-0 bg-card px-4 py-3.5 text-base text-foreground shadow-[inset_0_0_0_1.5px_var(--input)] outline-none focus-visible:shadow-[inset_0_0_0_2.5px_var(--accent-mark)]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <SubmitButton label={labels.save} pending={editPending} className={`${PILL_PRIMARY_CLASS} min-h-10`} />
              <button type="button" className={PILL_SMALL_MUTED_CLASS} onClick={() => setEditing(false)}>
                {labels.cancel}
              </button>
              <span data-slot="item-char-count" className="ml-auto text-[12.5px] text-muted-foreground">
                <MonoNumber value={`${String(length)} / ${String(maxItemChars)}`} />
              </span>
            </div>
            <FieldError message={errorText(editState, errorTexts)} />
          </form>
        ) : (
          <p className="m-0 min-w-0 break-words">{item.text}</p>
        )}
        {chips}
      </div>

      {editing ? null : confirming ? (
        <form action={deleteFormAction} className="flex flex-wrap items-center justify-end gap-2">
          {hidden}
          <p className="m-0 text-sm font-[650]">{labels.deleteConfirm}</p>
          <SubmitButton label={labels.delete} pending={deletePending} className={PILL_DANGER_CLASS} />
          <button type="button" className={PILL_SMALL_MUTED_CLASS} onClick={() => setConfirming(false)}>
            {labels.cancel}
          </button>
          <FieldError message={errorText(deleteState, errorTexts)} />
        </form>
      ) : (
        <div className="flex flex-wrap justify-end gap-2" data-print="hide">
          <button
            type="button"
            className={PILL_SMALL_MUTED_CLASS}
            onClick={() => {
              setLength(item.text.length);
              setEditing(true);
            }}
          >
            {labels.edit}
          </button>
          <button type="button" className={PILL_SMALL_MUTED_CLASS} onClick={() => setConfirming(true)}>
            {labels.delete}
          </button>
        </div>
      )}
    </div>
  );
}
