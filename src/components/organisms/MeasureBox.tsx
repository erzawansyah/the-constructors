"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/atoms/FieldError";
import { Button } from "@/components/ui/button";
import { CommitteeParade } from "@/components/molecules/CommitteeParade";
import { CommitteeStack } from "@/components/molecules/CommitteeStack";
import { RoleToggle, type CreatorRole } from "@/components/molecules/RoleToggle";
import {
  clearPendingRequest,
  readPendingRequest,
  savePendingRequest,
} from "@/lib/pending-request/pending-request";
import type { GenerateResult } from "@/app/actions/generate";

export type MeasureBoxProps = {
  /** `measure.heading`: the page's h1, which also labels the form. */
  heading: string;
  /** `measure.eyebrow`, shown above the heading when given. */
  eyebrow?: string;
  /** `measure.tagline`, shown under the heading when given. */
  tagline?: string;
  /** `measure.committee_note`, shown with the committee portraits beside the Generate button when given. */
  committeeNote?: string;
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
  eyebrow,
  tagline,
  committeeNote,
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
    <section
      data-slot="measure-hero"
      aria-labelledby={headingId}
      className="flex w-full min-w-0 flex-col items-center gap-6"
    >
      <div className="flex min-w-0 flex-col items-center gap-3 text-center">
        {eyebrow !== undefined ? (
          <span
            data-slot="measure-eyebrow"
            className="rise inline-flex items-center gap-2 rounded-full bg-[color-mix(in_oklch,var(--accent-mark)_14%,var(--card))] px-3 py-1.5 font-mono text-xs font-medium tracking-[0.06em] text-foreground uppercase before:size-[7px] before:flex-none before:rounded-full before:bg-accent-mark before:content-['']"
          >
            {eyebrow}
          </span>
        ) : null}
        <h1
          id={headingId}
          className="rise rise-1 display max-w-[16ch] text-[clamp(2.3rem,6vw,4rem)] text-balance"
        >
          {heading}
        </h1>
        {tagline !== undefined ? (
          <p data-slot="measure-tagline" className="rise rise-2 text-lg text-muted-foreground">
            {tagline}
          </p>
        ) : null}
      </div>
      <CommitteeParade className="rise rise-2 relative z-10 -mb-12 min-[760px]:-mb-14" />
      <form
        data-slot="measure-box"
        aria-labelledby={headingId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="rise rise-3 panel-lg relative flex w-full min-w-0 max-w-[50rem] flex-col gap-[18px] border bg-card p-5 pt-9 shadow-[var(--shadow-card),0_30px_80px_-40px_color-mix(in_oklch,var(--accent-mark)_55%,transparent)] min-[760px]:p-7 min-[760px]:pt-11"
      >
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
          className="field-sizing-content max-h-64 min-h-24 w-full resize-y rounded-[18px] border-0 bg-card px-4 py-3.5 text-base text-foreground shadow-[inset_0_0_0_1.5px_var(--input)] outline-none placeholder:text-muted-foreground focus-visible:shadow-[inset_0_0_0_2.5px_var(--accent-mark)]"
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          {committeeNote !== undefined ? <CommitteeStack note={committeeNote} /> : null}
          <Button
            type="submit"
            disabled={isPending}
            className="ml-auto h-12 px-6 text-[15.5px] font-[650]"
          >
            {generateLabel}
          </Button>
        </div>
      </form>
    </section>
  );
}
