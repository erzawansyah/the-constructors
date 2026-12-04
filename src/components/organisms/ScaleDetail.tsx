import { DisclaimerText } from "@/components/atoms/DisclaimerText";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { StatusLabel, type ScaleStatus } from "@/components/atoms/StatusLabel";
import { ItemLabelChip } from "@/components/molecules/ItemLabelChip";
import { ValidityLadderFull } from "@/components/molecules/ValidityLadderFull";
import type { ValidityTier } from "@/components/molecules/validity-tier";

export type ScaleDetailScale = {
  name: string;
  constructName: string;
  dimensions: string[];
  items: { id: string; text: string; dimension: string }[];
  responseFormat: { options: { value: number; label: string }[] };
  status: ScaleStatus;
  /** Resolved `dashboard.status_*` text for `status`. */
  statusLabel: string;
  dataPolicy: string;
  hideResults: boolean;
  responseCount: number;
  validityTier: number;
  creatorRole: "scientist" | "business";
};

export type ScaleDetailProps = {
  scale: ScaleDetailScale;
  ladderLabels: {
    rungLabels: Readonly<Record<ValidityTier, string>>;
    humanGate: string;
  };
  /** Resolved `scale.*` texts; the page resolves `dataPolicy` and `results` from the scale's values. */
  labels: {
    dimensionsHeading: string;
    itemsHeading: string;
    responseCountLabel: string;
    /** Label for the scale's data_policy value. */
    dataPolicy: string;
    /** Label for the scale's hide_results value. */
    results: string;
  };
  /** Screening_Draft_Disclaimer. */
  disclaimer: string;
  /** `business_disclaimer`; required to be passed for business scales. */
  businessDisclaimer?: string;
  /** Item ids changed or added after screening (report-and-review), with their label texts. */
  editedItemIds?: readonly string[];
  addedItemIds?: readonly string[];
  /** `review.edited_label`. */
  editedLabel?: string;
  /** `review.added_label`. */
  addedLabel?: string;
};

/** Read-only scale detail (Requirements 10.4–10.7); offers no control that changes the scale. */
export function ScaleDetail({
  scale,
  ladderLabels,
  labels,
  disclaimer,
  businessDisclaimer,
  editedItemIds = [],
  addedItemIds = [],
  editedLabel,
  addedLabel,
}: ScaleDetailProps) {
  if (scale.creatorRole === "business" && businessDisclaimer === undefined) {
    throw new Error("ScaleDetail needs businessDisclaimer for a scale with creatorRole business.");
  }
  return (
    <article data-slot="scale-detail" className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="break-words text-2xl font-semibold">{scale.name}</h1>
        <p className="break-words text-muted-foreground">{scale.constructName}</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusLabel status={scale.status} label={scale.statusLabel} />
          <span>{labels.dataPolicy}</span>
          <span>{labels.results}</span>
          <span className="flex gap-1">
            <span>{labels.responseCountLabel}</span>
            <MonoNumber value={scale.responseCount} />
          </span>
        </div>
      </header>
      <ValidityLadderFull
        tier={scale.validityTier}
        rungLabels={ladderLabels.rungLabels}
        humanGate={ladderLabels.humanGate}
        disclaimer={disclaimer}
      />
      {scale.creatorRole === "business" ? <DisclaimerText text={businessDisclaimer as string} /> : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{labels.dimensionsHeading}</h2>
        <ul className="flex flex-wrap gap-2">
          {scale.dimensions.map((dimension, index) => (
            <li key={`${index}:${dimension}`} className="rounded-md border px-2 py-1 text-sm">
              {dimension}
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{labels.itemsHeading}</h2>
        <ol className="flex flex-col gap-2">
          {scale.items.map((item, index) => (
            <li key={`${index}:${item.id}`} className="min-w-0 rounded-lg border p-3 text-sm">
              {(editedLabel !== undefined && editedItemIds.includes(item.id)) ||
              (addedLabel !== undefined && addedItemIds.includes(item.id)) ? (
                <p className="flex flex-wrap gap-1">
                  {editedLabel !== undefined && editedItemIds.includes(item.id) ? (
                    <ItemLabelChip text={editedLabel} kind="edited" />
                  ) : null}
                  {addedLabel !== undefined && addedItemIds.includes(item.id) ? (
                    <ItemLabelChip text={addedLabel} kind="added" />
                  ) : null}
                </p>
              ) : null}
              <p className="break-words">{item.text}</p>
              <p className="break-words text-muted-foreground">{item.dimension}</p>
            </li>
          ))}
        </ol>
      </section>
      <ul className="flex flex-wrap gap-2">
        {scale.responseFormat.options.map((option, index) => (
          <li key={`${index}:${option.value}`} className="flex gap-1 rounded-md border px-2 py-1 text-sm">
            <MonoNumber value={option.value} />
            <span>{option.label}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}
