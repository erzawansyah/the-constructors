import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * One link style for in-app navigation (app-shell-design R-HEADER, the
 * reference `.nav-pill`): a 44 px muted pill, foreground text, underline,
 * a little accent mixed in on hover. Links that add the arrow get the 3 px
 * nudge on hover when motion is allowed.
 */
export const NAV_LINK_CLASS =
  "group/nav inline-flex min-h-11 items-center gap-1.5 rounded-full bg-muted px-[18px] text-[15px] font-[650] " +
  "text-foreground underline underline-offset-[3px] outline-none transition-colors " +
  "hover:bg-[color-mix(in_oklch,var(--accent-mark)_14%,var(--muted))] hover:text-foreground " +
  "focus-visible:ring-3 focus-visible:ring-ring/50";

export type NavLinkProps = {
  href: string;
  children: ReactNode;
  /**
   * Below 640 px: 14 px side padding and no arrow, so a short link fits on the
   * header's first row beside the brand and the theme toggle on a phone.
   */
  compact?: boolean;
};

export function NavLink({ href, children, compact = false }: NavLinkProps) {
  return (
    <Link
      href={href}
      data-slot="nav-link"
      data-compact={compact ? "true" : undefined}
      className={compact ? `${NAV_LINK_CLASS} max-[639px]:px-3.5` : NAV_LINK_CLASS}
    >
      {children}
      <ArrowRight
        aria-hidden="true"
        className={
          "size-4 motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/nav:translate-x-[3px]" +
          (compact ? " max-[639px]:hidden" : "")
        }
      />
    </Link>
  );
}
