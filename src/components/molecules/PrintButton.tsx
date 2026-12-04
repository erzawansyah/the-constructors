"use client";

import { Button } from "@/components/ui/button";

export type PrintButtonProps = {
  /** Resolved `report.print_button`. */
  label: string;
  /** Extra classes, for example the outline pill on the report page. */
  className?: string;
};

/** Opens the browser print dialog. Hidden in the print view. */
export function PrintButton({ label, className }: PrintButtonProps) {
  return (
    <Button
      type="button"
      variant="outline"
      data-print="hide"
      {...(className === undefined ? {} : { className })}
      onClick={() => window.print()}
    >
      {label}
    </Button>
  );
}
