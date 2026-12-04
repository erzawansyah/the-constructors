import type { ReactNode } from "react";

import { SHELL_CONTAINER } from "./shell-layout";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

export type PageShellProps = {
  children: ReactNode;
  /** The page's own navigation, shown in the header between the brand and the theme toggle. */
  header?: ReactNode;
  /** The page's own footer content, shown before the source-code link. */
  footer?: ReactNode;
};

/**
 * Page frame (Requirements 2.1, 2.5; app-shell-design R-SHELL): the site
 * header, the main region and the site footer on every page, sharing one
 * container width. `min-w-0` and `break-words` keep long content inside a
 * 360 CSS px viewport. The header and footer read the site texts from
 * `SiteChromeProvider` (root layout) and hide in print.
 */
export function PageShell({ children, header, footer }: PageShellProps) {
  return (
    <div
      data-slot="page-shell"
      className="flex min-h-screen w-full min-w-0 flex-col overflow-x-clip"
    >
      <SiteHeader nav={header} />
      <main
        data-slot="page-shell-main"
        className={`${SHELL_CONTAINER} flex-1 break-words pt-6 pb-16 min-[760px]:pt-8`}
      >
        {children}
      </main>
      <SiteFooter>{footer}</SiteFooter>
    </div>
  );
}
