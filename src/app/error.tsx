"use client";

import { PageErrorView } from "@/components/templates/PageErrorView";

export default function Error(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PageErrorView {...props} />;
}
