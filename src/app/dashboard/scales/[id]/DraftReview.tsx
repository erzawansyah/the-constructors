import { deleteItem, editItemText, publishScale, renameScale } from "@/app/actions/scale-review";
import { RenameScaleForm } from "@/components/molecules/RenameScaleForm";
import { PublishForm } from "@/components/organisms/PublishForm";
import { ReviewHeader } from "@/components/organisms/ReviewHeader";
import { ReviewItems } from "@/components/organisms/ReviewItems";
import { get } from "@/lib/config";
import { copy } from "@/lib/copy/copy";
import { classifyEdits, type ItemEditRow } from "@/lib/review/edited";
import type { ScaleItem } from "@/lib/review/items";
import type { ReviewErrorCode } from "@/lib/review/state";
import { rungLabelsByTier } from "../../_lib/copy-maps";

export type DraftReviewProps = {
  row: {
    id: string;
    name: string;
    items: unknown;
    dimensions: unknown;
    validityTier: number;
    creatorRole: "scientist" | "business";
    pipelineRunId: string | null;
    updatedAt: string;
  };
  /** The item_edits rows of the scale, read by the page. */
  edits: readonly ItemEditRow[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`Scale ${what} is not a string.`);
  return value;
}

/** Error texts by code. The reserve codes read the save error: the reserve swap is cut. */
function errorTexts(): Record<ReviewErrorCode, string> {
  const save = copy("review.error_save");
  return {
    save_error: save,
    save_conflict: copy("review.error_conflict"),
    edit_empty: copy("review.error_edit_empty"),
    edit_too_long: copy("review.error_edit_too_long"),
    edit_unknown_item: save,
    rename_empty: copy("review.error_rename_empty"),
    rename_too_long: copy("review.error_rename_too_long"),
    publish_empty: copy("review.error_publish_empty"),
    publish_dimension_empty: copy("review.error_publish_dimension_empty"),
    publish_run_not_succeeded: copy("review.error_publish_run_not_succeeded"),
    publish_not_confirmed: copy("review.error_publish_not_confirmed"),
    reserve_unknown: save,
    reserve_duplicate: save,
    reserve_dimension_missing: save,
  };
}

/** The Review_Page of a draft scale (report-and-review FR-REV-01 to FR-REV-05). */
export function DraftReview({ row, edits }: DraftReviewProps) {
  const dimensions = (Array.isArray(row.dimensions) ? row.dimensions : []).map((d) => {
    if (!isRecord(d)) throw new Error("A scale dimension is not an object.");
    return str(d.name, "dimension name");
  });
  const items: ScaleItem[] = (Array.isArray(row.items) ? row.items : []).map((item) => {
    if (!isRecord(item)) throw new Error("A scale item is not an object.");
    return {
      ...item,
      id: str(item.id, "item id"),
      text: str(item.text, "item text"),
      dimension: str(item.dimension, "item dimension"),
      reverse_keyed: item.reverse_keyed === true,
    };
  });

  // Reads happen before the render so a null key stops the page with its name.
  const minimum = get("procedure", "content_panel.min_items_per_dimension");
  const maxItemChars = get("runtime", "review.max_item_chars");
  const maxNameChars = get("runtime", "review.max_name_chars");
  const { edited, added } = classifyEdits(edits);
  const errors = errorTexts();
  const rungLabels = rungLabelsByTier();
  const business = row.creatorRole === "business";

  return (
    <div data-slot="draft-review" className="flex min-w-0 flex-col gap-8">
      <ReviewHeader
        back={{ href: "/dashboard", label: copy("run_page.back_to_dashboard") }}
        statusLabel={copy("dashboard.status_draft")}
        eyebrow={copy("review.heading")}
        name={row.name}
        tier={row.validityTier}
        badgeLabel={rungLabels[row.validityTier as keyof typeof rungLabels]}
        badgeTemplate={get("copy", "badge.rung_template")}
        disclaimers={
          business
            ? [copy("screening_draft_disclaimer"), copy("business_disclaimer")]
            : [copy("screening_draft_disclaimer")]
        }
        tierNote={copy("review.tier_note")}
        report={
          row.pipelineRunId === null
            ? null
            : { href: `/runs/${row.pipelineRunId}/report`, label: copy("review.report_link") }
        }
        renameSlot={
          <RenameScaleForm
            scaleId={row.id}
            updatedAt={row.updatedAt}
            name={row.name}
            maxNameChars={maxNameChars}
            fieldLabel={copy("review.rename_label")}
            saveLabel={copy("review.save_button")}
            errorTexts={errors}
            action={renameScale}
          />
        }
      />
      <ReviewItems
        scaleId={row.id}
        updatedAt={row.updatedAt}
        items={items}
        dimensions={dimensions}
        minimum={minimum}
        warningTemplate={get("copy", "review.dimension_minimum_warning")}
        editedItemIds={edited}
        addedItemIds={added}
        maxItemChars={maxItemChars}
        labels={{
          ai: copy("report.label_ai_written"),
          edited: copy("review.edited_label"),
          added: copy("review.added_label"),
          edit: copy("review.edit_button"),
          save: copy("review.save_button"),
          cancel: copy("review.cancel_button"),
          delete: copy("review.delete_button"),
          deleteConfirm: copy("review.delete_confirm"),
          textField: copy("review.edit_button"),
        }}
        errorTexts={errors}
        editAction={editItemText}
        deleteAction={deleteItem}
      />
      <section
        data-slot="publish-panel"
        aria-labelledby="publish-heading"
        className="flex min-w-0 max-w-[820px] flex-col gap-4 rounded-[28px] bg-[color-mix(in_oklch,var(--accent-mark)_10%,var(--card))] p-5 min-[760px]:p-7"
      >
        <h2 id="publish-heading" className="m-0 font-heading text-[26px] font-bold min-[760px]:text-[28px]">
          {copy("review.publish_heading")}
        </h2>
        <PublishForm
          scaleId={row.id}
          updatedAt={row.updatedAt}
          role={row.creatorRole}
          policySentence={copy(business ? "consent.data_policy_private" : "consent.data_policy_research")}
          confirmLabel={copy("review.policy_confirm")}
          publishLabel={copy("review.publish_button")}
          hideResults={{
            legend: `${copy("scale.results_shown")} / ${copy("scale.results_hidden")}`,
            shown: copy("scale.results_shown"),
            hidden: copy("scale.results_hidden"),
          }}
          errorTexts={errors}
          action={publishScale}
        />
      </section>
    </div>
  );
}
