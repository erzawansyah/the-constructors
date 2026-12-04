"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { MemberPortrait } from "@/components/atoms/MemberPortrait";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { AGENT_COLORS } from "@/lib/visual/portrait-geometry";
import type { StageName } from "@/pipeline/registry";

export type ReportTabsEntry = {
  /** Anchor id of a report section on the page. */
  id: string;
  /** Resolved section heading. */
  label: string;
  /** The committee member whose work the section shows; none for mixed or human work. */
  stage?: StageName;
  /** How many rows the section holds, when it is a list. */
  count?: number;
};

export type ReportTabsProps = {
  /** Names the navigation (the report heading). */
  label: string;
  /** The report's sections in page order. */
  entries: readonly ReportTabsEntry[];
};

/**
 * The report's sections as a board of coloured tiles that work as tabs, so
 * the page shows one section at a time instead of one very long column. A
 * tile carries the portrait and tint of the member whose work the section
 * shows, the section name and, for lists, the row count. Each tile is still a
 * link to its section: without JavaScript every section stays on the page and
 * the links jump to them. With JavaScript the other sections are marked
 * `data-tab-hidden` (hidden on screen only, so print keeps every section),
 * the address hash follows the open section, and a hash in the address opens
 * that section. One scrolling row on a phone, a grid from 760 px.
 */
export function ReportTabs({ label, entries }: ReportTabsProps) {
  const [active, setActive] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  // After mount: open the section named by the address hash, else the first one.
  useEffect(() => {
    const ids = entries.map((entry) => entry.id);
    const fromHash = () => {
      const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
      setActive(ids.includes(hash) ? hash : (ids[0] ?? null));
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [entries]);

  useEffect(() => {
    if (active === null) return;
    for (const entry of entries) {
      const section = document.getElementById(entry.id);
      if (section === null) continue;
      if (entry.id === active) section.removeAttribute("data-tab-hidden");
      else section.setAttribute("data-tab-hidden", "true");
    }
    return () => {
      for (const entry of entries) {
        document.getElementById(entry.id)?.removeAttribute("data-tab-hidden");
      }
    };
  }, [active, entries]);

  function open(id: string) {
    setActive(id);
    window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
    // Keep the tiles in view when the reader was further down a long section.
    const nav = navRef.current;
    if (nav !== null && nav.getBoundingClientRect().top < 0) {
      nav.scrollIntoView({ block: "start" });
    }
  }

  return (
    <nav
      data-slot="report-toc"
      data-print="hide"
      ref={navRef}
      aria-label={label}
      data-active={active ?? undefined}
      className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 py-1 min-[760px]:grid min-[760px]:grid-cols-4 min-[760px]:overflow-visible min-[1100px]:grid-cols-7"
    >
      {entries.map((entry) => {
        const current = entry.id === active;
        const look = entry.stage === undefined ? null : AGENT_COLORS[entry.stage];
        return (
          <a
            key={entry.id}
            href={`#${entry.id}`}
            data-slot="report-tab"
            data-stage={entry.stage}
            aria-current={current ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              open(entry.id);
            }}
            style={
              look === null
                ? undefined
                : ({ "--member-color": look.color, "--member-tint": look.tint } as CSSProperties)
            }
            className={
              "group/tab relative flex w-[9.5rem] flex-none snap-start flex-col gap-2 overflow-hidden rounded-[20px] border p-3 text-foreground no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:transition-[translate,box-shadow] motion-safe:duration-200 min-[760px]:w-auto " +
              (look === null ? "bg-muted " : "member-tint ") +
              (current
                ? "shadow-[0_0_0_2.5px_var(--foreground),var(--shadow-card)]"
                : "hover:shadow-card motion-safe:hover:-translate-y-0.5")
            }
          >
            <span className="flex items-center justify-between gap-2">
              {entry.stage === undefined ? (
                <span
                  aria-hidden="true"
                  className="size-8 flex-none rounded-full bg-[color-mix(in_oklch,var(--foreground)_16%,transparent)]"
                />
              ) : (
                <MemberPortrait
                  stage={entry.stage}
                  state="answered"
                  hideProp
                  className="size-8 shadow-[0_0_0_2px_var(--card)]"
                />
              )}
              {entry.count === undefined ? null : (
                <span data-slot="report-tab-count" className="font-mono text-lg leading-none font-medium">
                  <MonoNumber value={entry.count} />
                </span>
              )}
            </span>
            <span className="min-w-0 text-[13.5px] leading-tight font-[650] [overflow-wrap:anywhere]">
              {entry.label}
            </span>
            {look === null ? null : (
              <span
                aria-hidden="true"
                className={
                  "absolute inset-x-0 bottom-0 h-1 bg-(--member-color) motion-safe:transition-opacity " +
                  (current ? "opacity-100" : "opacity-0 group-hover/tab:opacity-60")
                }
              />
            )}
          </a>
        );
      })}
    </nav>
  );
}
