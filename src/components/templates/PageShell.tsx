import type { ReactNode } from "react";

export type PageShellProps = {
  children: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
};

/**
 * Page frame (Requirements 2.1, 2.5): optional header and footer around a
 * main region. `min-w-0` and `break-words` keep long content inside a
 * 360 CSS px viewport.
 */
export function PageShell({ children, header, footer }: PageShellProps) {
  return (
    <div
      data-slot="page-shell"
      className="flex min-h-screen w-full min-w-0 flex-col overflow-x-clip"
    >
      {header ? (
        <header data-slot="page-shell-header" className="w-full min-w-0 border-b px-4 py-3 min-[760px]:px-7">
          {header}
        </header>
      ) : null}
      <main
        data-slot="page-shell-main"
        className="mx-auto w-full min-w-0 max-w-5xl flex-1 break-words px-4 py-6 min-[760px]:px-7"
      >
        {children}
      </main>
      {footer ? (
        <footer data-slot="page-shell-footer" className="w-full min-w-0 border-t px-4 py-3 min-[760px]:px-7">
          {footer}
        </footer>
      ) : null}
    </div>
  );
}
