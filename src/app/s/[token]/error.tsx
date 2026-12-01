"use client";

import { PageErrorView } from "@/components/templates/PageErrorView";

/** Segment error boundary (Requirement 1.12); must itself be a Client Component. */
export default function RespondentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PageErrorView error={error} reset={reset} />;
}
