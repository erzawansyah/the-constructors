import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** One link style for in-app navigation: tinted pill, underline, decorative arrow. */
export const NAV_LINK_CLASS =
  "inline-flex items-center gap-1.5 rounded-full bg-accent-mark/10 px-3 py-1 text-sm font-medium " +
  "text-accent-mark underline underline-offset-4 hover:bg-accent-mark/15";

export type NavLinkProps = { href: string; children: ReactNode };

export function NavLink({ href, children }: NavLinkProps) {
  return (
    <Link href={href} data-slot="nav-link" className={NAV_LINK_CLASS}>
      {children}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  );
}
