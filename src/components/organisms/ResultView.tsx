import { DisclaimerText } from "@/components/atoms/DisclaimerText";
import {
  DimensionFeedback,
  type DimensionFeedbackProps,
} from "@/components/molecules/DimensionFeedback";
import { ProgressBar } from "@/components/molecules/ProgressBar";
import { ShareButton } from "./ShareButton";

type NormsProgress = {
  /** Total_Response_Count from the Feedback_Function. */
  count: number;
  /** Norms_Target (`feedback_tiers.tier3_min`). */
  target: number;
  /** Raw `respondent.norms_progress_template`. */
  template: string;
};

type ShareControl = { url: string; label: string; confirmText: string } | null;

export type ResultViewProps = {
  /** `respondent.result_disclaimer`; always the first block (Requirement 9.22). */
  disclaimer: string;
  body:
    | {
        kind: "scores";
        sections: DimensionFeedbackProps[];
        normsProgress: NormsProgress;
        share: ShareControl;
      }
    | {
        kind: "hidden";
        thankYou: string;
        normsProgress: NormsProgress;
        share: ShareControl;
      }
    | { kind: "feedback_error"; savedError: string };
};

function NormsAndShare({
  normsProgress,
  share,
}: {
  normsProgress: NormsProgress;
  share: ShareControl;
}) {
  return (
    <>
      <ProgressBar
        current={normsProgress.count}
        total={normsProgress.target}
        template={normsProgress.template}
        templateName="respondent.norms_progress_template"
        placeholders={{ current: "count", total: "target" }}
      />
      {share === null ? null : (
        <ShareButton url={share.url} label={share.label} confirmText={share.confirmText} />
      )}
    </>
  );
}

/** Respondent result page content (Requirements 9.1–9.22). */
export function ResultView({ disclaimer, body }: ResultViewProps) {
  return (
    <div data-slot="result-view" data-kind={body.kind} className="flex flex-col gap-6">
      <DisclaimerText text={disclaimer} />
      {body.kind === "scores" ? (
        <>
          {body.sections.map((section, index) => (
            <DimensionFeedback key={`${index}:${section.dimensionName}`} {...section} />
          ))}
          <NormsAndShare normsProgress={body.normsProgress} share={body.share} />
        </>
      ) : body.kind === "hidden" ? (
        <>
          <p>{body.thankYou}</p>
          <NormsAndShare normsProgress={body.normsProgress} share={body.share} />
        </>
      ) : (
        <p role="alert">{body.savedError}</p>
      )}
    </div>
  );
}
