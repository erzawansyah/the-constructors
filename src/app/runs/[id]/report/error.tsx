"use client";

import { PageErrorView } from "@/components/templates/PageErrorView";

export default function ReportError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageErrorView error={props.error} reset={props.reset} />;
}
