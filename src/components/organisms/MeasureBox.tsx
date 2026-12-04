"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/atoms/FieldError";
import { Button } from "@/components/ui/button";
import { RoleToggle, type CreatorRole } from "@/components/molecules/RoleToggle";
import {
  clearPendingRequest,
  readPendingRequest,
  savePendingRequest,
} from "@/lib/pending-request/pending-request";
import type { GenerateResult } from "@/app/actions/generate";

export type MeasureBoxProps = {
  heading: string;
  /** `measure.tagline`, shown under the heading when given. */
  tagline?: string;
  roleLabels: { scientist: string; business: string };
  /** `measure.role_desc_*`, shown in the role tiles when given. */
  roleDescriptions?: { scientist: string; business: string };
  generateLabel: string;
  /** Shown when the text is empty or no role is chosen (run-screen Requirement 1.6). */
  validationMessage: string;
  /** Shown when a kept request was restored after sign-up or sign-in (2.3). */
  restoredNotice: string;
  signedIn: boolean;
  signUpHrefs: { scientist: string; business: string };
  /** Server action bound by the page. */
  generate: (
    requestText: string,
    creatorRole: CreatorRole,
  ) => Promise<GenerateResult>;
};

/**
 * The landing-page "what do you want to measure" form (run-screen
 * Requirements 1, 2). Client component: it holds the text and the role choice.
 */
export function MeasureBox({
  heading,
  tagline,
  roleLabels,
  roleDescriptions,
  generateLabel,
  validationMessage,
  restoredNotice,
  signedIn,
  signUpHrefs,
  generate,
}: MeasureBoxProps) {
  const headingId = useId();
  const errorId = useId();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [topic, setTopic] = useState("");
  const [role, setRole] = useState<CreatorRole | null>(null);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let pending = null;
    try {
      pending = readPendingRequest(window.sessionStorage);
    } catch {
      return;
    }
    if (pending === null) return;
    setTopic(pending.requestText);
    setRole(pending.creatorRole);
    setRestored(true);
  }, [signedIn]);

  function goSignedOut(text: string, chosen: CreatorRole, href: string) {
    try {
      savePendingRequest(window.sessionStorage, {
        requestText: text,
        creatorRole: chosen,
      });
    } catch {
      // Storage blocked: the visitor still goes to sign-up.
    }
    router.push(href);
  }

  function submit() {
    setMessage(undefined);
    if (topic.trim() === "" || role === null) {
      setMessage(validationMessage);
      return;
    }
    const text = topic;
    const chosen = role;
    if (!signedIn) {
      startTransition(() => {
        goSignedOut(text, chosen, signUpHrefs[chosen]);
      });
      return;
    }
    startTransition(async () => {
      const result = await generate(text, chosen);
      if (result.status === "started") {
        clearPendingRequest(window.sessionStorage);
        router.push(`/runs/${encodeURIComponent(result.runId)}`);
      } else if (result.status === "refused") {
        setMessage(result.message);
      } else {
        goSignedOut(text, chosen, result.signUpHref);
      }
    });
  }

  return (
    <form
      data-slot="measure-box"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="panel-lg flex w-full flex-col gap-4 border bg-card p-5 shadow-card"
    >
      <h2 id={headingId} className="font-heading text-xl font-semibold">
        {heading}
      </h2>
      {tagline !== undefined ? (
        <p data-slot="measure-tagline" className="-mt-2 text-muted-foreground">
          {tagline}
        </p>
      ) : null}
      {/* shortcut: field-sizing works only in Chromium; elsewhere the textarea keeps four rows and scrolls. */}
      <textarea
        name="topic"
        rows={4}
        value={topic}
        onChange={(event) => setTopic(event.target.value)}
        aria-labelledby={headingId}
        aria-describedby={
          message !== undefined && message !== "" ? errorId : undefined
        }
        className="field-sizing-content max-h-64 min-h-24 w-full resize-y rounded-[1.5rem] border border-input bg-transparent px-4 py-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-accent-mark focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
      />
      <RoleToggle
        value={role}
        onChange={setRole}
        labels={roleLabels}
        descriptions={roleDescriptions}
        name="role"
        labelledBy={headingId}
      />
      <div aria-live="polite">
        {restored ? (
          <p className="text-sm text-muted-foreground">{restoredNotice}</p>
        ) : null}
      </div>
      <FieldError id={errorId} message={message} />
      <div>
        <Button type="submit" disabled={isPending}>
          {generateLabel}
        </Button>
      </div>
    </form>
  );
}
