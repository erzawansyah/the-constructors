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
    <p data-slot="dimension-warning" role="status" className="text-sm text-waiting-ink">
      <TemplateText
        templateName="review.dimension_minimum_warning"
        template={template}
        values={{
          dimension,
          count: <MonoNumber value={count} />,
          minimum: <MonoNumber value={minimum} />,
        }}
      />
    </p>
  );
}
