"use client";

import type { ReactNode } from "react";

import { BrandDots } from "@/components/atoms/BrandMark";
import { SOURCE_URL } from "@/lib/site";

import { SHELL_CONTAINER } from "./shell-layout";
import { useSiteChrome } from "./SiteChrome";

export type SiteFooterProps = { children?: ReactNode };

/**
 * Footer of every page (app-shell-design R-FOOTER): the brand dots with the
 * brand and license line on the left; the page's own footer content, then the
 * source-code link on the right.
 */
export function SiteFooter({ children }: SiteFooterProps) {
  const site = useSiteChrome();
  return (
    <footer
      data-slot="page-shell-footer"
      data-print="hide"
      className="w-full min-w-0 border-t text-sm text-muted-foreground"
    >
      <div className={`${SHELL_CONTAINER} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-7`}>
        <p className="flex min-w-0 items-center gap-2.5">
          <BrandDots />
          <span>
            {site.brand} · {site.footerLicense}
          </span>
        </p>
        <div data-slot="page-shell-footer-links" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
          {children}
          <a
            href={SOURCE_URL}
            className="rounded-sm text-accent-mark underline underline-offset-[3px] outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {site.footerSource}
          </a>
        </div>
      </div>
    </footer>
  );
}
