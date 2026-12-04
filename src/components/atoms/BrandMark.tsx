import Link from "next/link";

import { cn } from "@/lib/utils";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";

/** Eight decorative dots in the member colours, a 4 x 2 grid (app-shell-design R-HEADER). */
export function BrandDots({ className }: { className?: string }) {
  return (
    <span
      data-slot="brand-dots"
      aria-hidden="true"
      className={cn("grid flex-none grid-cols-[repeat(4,8px)] gap-[3px]", className)}
    >
      {COMMITTEE_STAGES.map((stage) => (
        <i
          key={stage}
          data-stage={stage}
          className="block size-2 rounded-full"
          style={{ backgroundColor: AGENT_COLORS[stage].color }}
        />
      ))}
    </span>
  );
}

export type BrandMarkProps = { name: string; href: string; className?: string };

/** The brand: the dots, then the name in Fraunces 800, linking home. */
export function BrandMark({ name, href, className }: BrandMarkProps) {
  return (
    <Link
      href={href}
      data-slot="brand-mark"
      className={cn(
        "inline-flex min-h-11 items-center gap-2.5 rounded-full text-foreground no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
    >
      <BrandDots />
      <span className="font-display text-[19px] font-extrabold whitespace-nowrap tracking-[-0.02em] [font-variation-settings:'SOFT'_100,'WONK'_0] min-[760px]:text-[21px]">
        {name}
      </span>
    </Link>
  );
}
