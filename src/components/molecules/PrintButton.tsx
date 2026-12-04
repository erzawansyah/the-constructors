"use client";

import { Button } from "@/components/ui/button";

export type PrintButtonProps = {
  /** Resolved `report.print_button`. */
  label: string;
};

/** Opens the browser print dialog. Hidden in the print view. */
export function PrintButton({ label }: PrintButtonProps) {
  return (
    <Button type="button" variant="outline" data-print="hide" onClick={() => window.print()}>
      {label}
    </Button>
  );
}
