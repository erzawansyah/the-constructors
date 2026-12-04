"use client";

import { useState } from "react";
import { NavLink } from "@/components/atoms/NavLink";
import { PILL_OUTLINE_CLASS, PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";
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
  /** Link to the catalog shown under the closing text, so the page is no dead end. */
  catalogLink: { href: string; label: string };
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
  catalogLink,
  onAgree,
}: ConsentScreenProps) {
  const [declined, setDeclined] = useState(false);
  if (declined) {
    return (
      <div data-slot="consent-declined" className="flex flex-col items-start gap-4">
        <p role="status">{declineClosing}</p>
        <NavLink href={catalogLink.href}>{catalogLink.label}</NavLink>
      </div>
    );
  }
  return (
    <section data-slot="consent-screen" className="flex flex-col gap-4">
      <h1 className="font-heading text-[28px] leading-tight font-bold">{title}</h1>
      <p data-slot="consent-intro" className="text-sm text-muted-foreground">
        {intro}
      </p>
      <p className="leading-relaxed">{body}</p>
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={onAgree} className={PILL_PRIMARY_CLASS}>
          {agreeLabel}
        </Button>
        <Button type="button" variant="outline" onClick={() => setDeclined(true)} className={PILL_OUTLINE_CLASS}>
          {declineLabel}
        </Button>
      </div>
    </section>
  );
}
