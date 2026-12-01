"use client";

import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import type { CancelRunResult } from "@/app/actions/pipeline-run";

/**
 * Cancel control with an inline confirmation (run-screen Requirements 8.3 to 8.5, 8.9).
 * Opening and closing the confirmation make no call. Every text and the action arrive by props.
 */
export function CancelControl({
  cancelButton,
  cancelPrompt,
  cancelYes,
  cancelNo,
  runId,
  cancelAction,
  onResult,
}: {
  cancelButton: string;
  cancelPrompt: string;
  cancelYes: string;
  cancelNo: string;
  runId: string;
  cancelAction: (runId: string) => Promise<CancelRunResult>;
  onResult: (result: CancelRunResult) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await cancelAction(runId);
      setConfirming(false);
      onResult(result);
    });
  }

  if (!confirming) {
    return (
      <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
        {cancelButton}
      </Button>
    );
  }

  return (
    <div role="group" aria-label={cancelPrompt} className="flex flex-col gap-3">
      <p>{cancelPrompt}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="destructive" disabled={pending} onClick={confirm}>
          {cancelYes}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          {cancelNo}
        </Button>
      </div>
    </div>
  );
}
