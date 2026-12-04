import type { ReactNode } from "react";

import { CommitteeStripe } from "@/components/atoms/CommitteeStripe";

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
      className="relative mx-auto w-full min-w-0 max-w-xl overflow-hidden break-words panel-lg border bg-card p-4 pt-6 text-card-foreground shadow-card sm:p-6 sm:pt-8 min-[760px]:p-8 min-[760px]:pt-10"
    >
      <CommitteeStripe className="absolute inset-x-0 top-0" />
      {children}
    </div>
  );
}
