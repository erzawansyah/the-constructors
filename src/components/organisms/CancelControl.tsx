"use client";

import { useEffect, useRef, useState, useTransition } from "react";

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
  onPendingChange,
}: {
  cancelButton: string;
  cancelPrompt: string;
  cancelYes: string;
  cancelNo: string;
  runId: string;
  cancelAction: (runId: string) => Promise<CancelRunResult>;
  onResult: (result: CancelRunResult) => void;
  /** Called with true while the cancel request is in flight, false after. */
  onPendingChange?: (pending: boolean) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const cancelNoRef = useRef<HTMLButtonElement>(null);
  const [restoreFocus, setRestoreFocus] = useState(false);

  // Opening the confirmation moves focus to "keep the run" (Requirement 16.8).
  useEffect(() => {
    if (confirming) cancelNoRef.current?.focus();
  }, [confirming]);

  // Closing with "keep the run" returns focus to the cancel button (Requirement 16.9).
  // "cancelYes" never sets the flag, so it moves no focus.
  useEffect(() => {
    if (!confirming && restoreFocus) {
      cancelButtonRef.current?.focus();
      setRestoreFocus(false);
    }
  }, [confirming, restoreFocus]);

  function confirm() {
    onPendingChange?.(true);
    startTransition(async () => {
      let result: CancelRunResult;
      try {
        result = await cancelAction(runId);
      } finally {
        onPendingChange?.(false);
      }
      setConfirming(false);
      onResult(result);
    });
  }

  if (!confirming) {
    return (
      <Button
        ref={cancelButtonRef}
        type="button"
        variant="outline"
        onClick={() => setConfirming(true)}
      >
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
          ref={cancelNoRef}
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            setRestoreFocus(true);
            setConfirming(false);
          }}
        >
          {cancelNo}
        </Button>
      </div>
    </div>
  );
}
