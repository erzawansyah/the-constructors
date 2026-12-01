"use client";

import { PageErrorView } from "@/components/templates/PageErrorView";

export default function DashboardError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageErrorView error={props.error} reset={props.reset} />;
}
