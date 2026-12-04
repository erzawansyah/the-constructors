import { ReportSection } from "@/components/molecules/ReportSection";
import type { RunReport } from "@/agents/reporter/schemas";

export type ReportExistingScalesProps = {
  existingScales: RunReport["existingScales"];
  works: RunReport["works"];
  labels: {
    section: string;
    /** `report.no_existing_scales`. */
    none: string;
    /** `report.scale_note_label`. */
    noteLabel: string;
    doiVerified: string;
    doiUnverified: string;
    doiMissing: string;
    licenseUnknown: string;
  };
};

/** Existing scales the committee found, or the no-scales text. */
export function ReportExistingScales({ existingScales, works, labels }: ReportExistingScalesProps) {
  const found = existingScales.found;
  const titles = Object.fromEntries(works.map((w) => [w.workKey, w.title]));
  return (
    <ReportSection id="existing-scales" heading={labels.section}>
      {found.length === 0 ? (
        <p>{labels.none}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {found.map((scale) => (
            <li key={scale.id} className="min-w-0">
              <p className="font-medium">{scale.name}</p>
              <p className="text-sm">{scale.constructMeasured}</p>
              {scale.note === undefined ? null : (
                <p className="text-sm">
                  <span className="font-medium">{labels.noteLabel}</span> {scale.note}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {Object.hasOwn(titles, scale.workKey) ? titles[scale.workKey] : scale.workKey}
              </p>
              <p className="text-xs text-muted-foreground">
                {scale.doi === null ? labels.doiMissing : scale.doi}
                {scale.doi === null
                  ? null
                  : ` (${scale.doiStatus === "verified" ? labels.doiVerified : labels.doiUnverified})`}
                {" · "}
                {labels.licenseUnknown}
              </p>
            </li>
          ))}
        </ul>
      )}
    </ReportSection>
  );
}
