"use client";

import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export type SubmitButtonProps = {
  label: string;
  /** True while the form action runs; the button is disabled meanwhile. */
  pending: boolean;
  disabled?: boolean;
  /** Extra classes on the button (size, alignment). */
  className?: string;
};

/**
 * Form submit button wrapping ui/button. Client component because it reflects
 * the pending state of a form action (Requirements 8.12, 13.3).
 */
export function SubmitButton({ label, pending, disabled, className }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      className={className}
      data-slot="submit-button"
      disabled={pending || disabled === true}
      aria-busy={pending}
    >
      {pending ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
      {label}
    </Button>
  );
}
