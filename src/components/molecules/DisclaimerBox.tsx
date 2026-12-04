import { TriangleAlert } from "lucide-react";

import { DisclaimerText } from "@/components/atoms/DisclaimerText";

export type DisclaimerBoxProps = {
  /** Resolved disclaimer texts, in order; each stays a DisclaimerText. */
  texts: readonly string[];
};

/** The creator-facing disclaimers in one rounded, bordered box with a decorative warning icon. */
export function DisclaimerBox({ texts }: DisclaimerBoxProps) {
  return (
    <div
      data-slot="disclaimer-box"
      className="flex min-w-0 items-start gap-2.5 rounded-[18px] bg-card px-[18px] py-3.5 shadow-[inset_0_0_0_1.5px_var(--input)]"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-[18px] shrink-0" />
      <div className="flex min-w-0 flex-col gap-1.5 [&_[data-slot=disclaimer-text]]:text-[14.5px] [&_[data-slot=disclaimer-text]]:font-semibold [&_[data-slot=disclaimer-text]]:text-foreground">
        {texts.map((text, i) => (
          <DisclaimerText key={i} text={text} />
        ))}
      </div>
    </div>
  );
}
