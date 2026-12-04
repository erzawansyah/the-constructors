"use client";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

import { PageShell } from "./PageShell";

export type PageErrorViewProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

/**
 * Shared view for every segment's `error.tsx` (Requirement 1.12).
 *
 * A client component cannot call the copy helper, so it shows only text that
 * the server already built in code: the ConfigError message, which names the
 * key (full text in development; in production Next.js forwards only the
 * digest, which matches the server log line).
 *
 * It sits in the same page frame as every other page (app-shell-design
 * R-OTHER-PAGES); the frame's texts come from `SiteChromeProvider`, which the
 * root layout renders around every page, error pages included.
 */
export function PageErrorView({ error, reset }: PageErrorViewProps) {
  return (
    <PageShell>
      <div
        role="alert"
        data-slot="page-error"
        className="mx-auto w-full min-w-0 max-w-xl break-words p-4 sm:p-6"
      >
        <p>{error.message}</p>
        {error.digest !== undefined ? (
          <p className="mt-2 font-mono text-sm text-muted-foreground">{error.digest}</p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Retry"
          className="mt-4"
          onClick={reset}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </div>
    </PageShell>
  );
}
