import type { ReactNode } from "react";

export type CenteredCardProps = {
  children: ReactNode;
};

/**
 * Single-column card for consent, auth and result screens (Requirement 2.5).
 * Width is capped and never exceeds the viewport, so 360 CSS px fits.
 */
export function CenteredCard({ children }: CenteredCardProps) {
  return (
    <div
      data-slot="centered-card"
      className="mx-auto w-full min-w-0 max-w-xl break-words rounded-lg border bg-card p-4 text-card-foreground shadow-sm sm:p-6"
    >
      {children}
    </div>
  );
}
