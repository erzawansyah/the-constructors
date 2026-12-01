import { FlaskConical } from "lucide-react";

import { IconLabel } from "@/components/atoms/IconLabel";

export type StubNoticeProps = {
  text: string;
};

/** Notice that a run uses stub stages (Requirement 10.1). */
export function StubNotice({ text }: StubNoticeProps) {
  return (
    <p data-slot="stub-notice" className="text-sm text-muted-foreground">
      <IconLabel icon={FlaskConical} label={text} />
    </p>
  );
}
