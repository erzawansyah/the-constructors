import { CircleAlert } from "lucide-react";

import { MonoNumber } from "@/components/atoms/MonoNumber";
import { TemplateText } from "./TemplateText";

export type DimensionWarningProps = {
  dimension: string;
  count: number;
  minimum: number;
  /** Raw `review.dimension_minimum_warning`, placeholders {dimension}, {count}, {minimum}. */
  template: string;
};

/** Notice for a dimension below the minimum item count. The delete stays allowed. */
export function DimensionWarning({ dimension, count, minimum, template }: DimensionWarningProps) {
  return (
    <p
      data-slot="dimension-warning"
      role="status"
      className="m-0 flex items-start gap-2.5 rounded-2xl bg-[color-mix(in_oklch,var(--dropped)_9%,var(--card))] px-4 py-3 text-sm font-semibold text-foreground shadow-[inset_0_0_0_1.5px_var(--dropped)]"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0 text-dropped" />
      <span className="min-w-0">
      <TemplateText
        templateName="review.dimension_minimum_warning"
        template={template}
        values={{
          dimension,
          count: <MonoNumber value={count} />,
          minimum: <MonoNumber value={minimum} />,
        }}
      />
      </span>
    </p>
  );
}
