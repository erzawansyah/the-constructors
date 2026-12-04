"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export type ConsentScreenProps = {
  title: string;
  /** Already filled with the `{data_policy}` text by the page. */
  body: string;
  /** Scale intro (`respondent.intro_template`), filled by the page; shown between title and body. */
  intro: string;
  agreeLabel: string;
  declineLabel: string;
  /** Shown after decline; nothing is submitted (Requirement 7.6). */
  declineClosing: string;
  /** Called on agree; the page then shows the first item (Requirement 7.7). */
  onAgree: () => void;
};

/** Informed-consent screen (Requirements 7.3, 7.6, 7.7). */
export function ConsentScreen({
  title,
  body,
  intro,
  agreeLabel,
  declineLabel,
  declineClosing,
  onAgree,
}: ConsentScreenProps) {
  const [declined, setDeclined] = useState(false);
  if (declined) {
    return (
      <p data-slot="consent-declined" role="status">
        {declineClosing}
      </p>
    );
  }
  return (
    <section data-slot="consent-screen" className="panel-lg flex flex-col gap-4 border bg-card p-5 shadow-card min-[760px]:p-8">
      <h1 className="font-heading text-2xl font-semibold">{title}</h1>
      <p data-slot="consent-intro" className="text-sm text-muted-foreground">
        {intro}
      </p>
      <p className="leading-relaxed">{body}</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={onAgree}>
          {agreeLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => setDeclined(true)}>
          {declineLabel}
        </Button>
      </div>
    </section>
  );
}
