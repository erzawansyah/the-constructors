import { MonoNumber } from "@/components/atoms/MonoNumber";
import { TemplateText } from "./TemplateText";

export type DimensionFeedbackProps =
  | {
      /** Dimension name from `dimension_names` (database text). */
      dimensionName: string;
      tier: 1;
      /** The Respondent's own mean score on this dimension, as returned (Requirement 9.9). */
      ownMean: number;
      /** `feedback.tier1`, which has no placeholder. */
      tierText: string;
    }
  | {
      dimensionName: string;
      tier: 2 | 3;
      /** Integer Percentile_Rank as returned by the Feedback_Function (Requirement 9.12). */
      percentile: number;
      /** Raw `result_phrasing.allowed[0]`, with `{dimension}` and `{percentile}` unfilled. */
      percentileTemplate: string;
      /** Comparison_Count, filled into `{count}` of the tier template. */
      comparisonCount: number;
      /** Raw `feedback.tier2` or `feedback.tier3`, with `{count}` unfilled. */
      tierTemplate: string;
    };

const PERCENTILE_TEMPLATE_KEY = "result_phrasing.allowed[0]";

/**
 * One result section per dimension (Requirements 9.1, 9.8–9.11, 9.13, 9.14).
 * Tier 1 shows the own mean as self-reflection with no comparison; tiers 2
 * and 3 show the percentile sentence, a decorative meter filled to the
 * percentile, and the tier text. Every number renders through MonoNumber
 * inside the owner's template.
 */
export function DimensionFeedback(props: DimensionFeedbackProps) {
  return (
    <section
      data-slot="dimension-feedback"
      data-tier={props.tier}
      className="flex min-w-0 flex-col gap-2 rounded-[1.25rem] bg-muted/60 p-4 min-[760px]:p-5"
    >
      <h2 className="font-display text-xl leading-tight font-[750] [overflow-wrap:anywhere]">
        {props.dimensionName}
      </h2>
      {props.tier === 1 ? (
        <>
          <p className="text-[2.5rem] leading-none font-medium text-accent-mark">
            <MonoNumber value={props.ownMean} />
          </p>
          <p className="text-sm text-muted-foreground">{props.tierText}</p>
        </>
      ) : (
        <>
          <p>
            <TemplateText
              templateName={PERCENTILE_TEMPLATE_KEY}
              template={props.percentileTemplate}
              values={{
                dimension: props.dimensionName,
                percentile: <MonoNumber value={props.percentile} />,
              }}
            />
          </p>
          <div
            data-slot="percentile-meter"
            aria-hidden="true"
            className="relative my-1.5 h-2.5 rounded-full bg-border"
          >
            <div
              className="h-full rounded-full bg-accent-mark"
              style={{ width: `${Math.min(100, Math.max(0, props.percentile))}%` }}
            />
            <span
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card bg-accent-mark shadow-card"
              style={{ left: `${Math.min(100, Math.max(0, props.percentile))}%` }}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            <TemplateText
              templateName={`feedback.tier${props.tier}`}
              template={props.tierTemplate}
              values={{ count: <MonoNumber value={props.comparisonCount} /> }}
            />
          </p>
        </>
      )}
    </section>
  );
}
