"use client";

import { useSyncExternalStore, type ReactNode } from "react";

import { BrandMark } from "@/components/atoms/BrandMark";
import { ThemeToggle } from "@/components/atoms/ThemeToggle";

import { SHELL_CONTAINER } from "./shell-layout";
import { useSiteChrome } from "./SiteChrome";

/** Scroll distance in CSS px after which the header shows its border and shadow (as on the landing site). */
const SCROLLED_AFTER_PX = 8;

function subscribe(onChange: () => void): () => void {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

function isScrolled(): boolean {
  return window.scrollY > SCROLLED_AFTER_PX;
}

function serverSnapshot(): boolean {
  return false;
}

export type SiteHeaderProps = { nav?: ReactNode };

/**
 * Sticky, see-through page header (app-shell-design R-HEADER): brand, the
 * page navigation, then the theme toggle. From 640 px one row; below, the
 * navigation takes its own row under the brand and toggle. Without JavaScript
 * the bar renders without the scrolled border and shadow.
 */
export function SiteHeader({ nav }: SiteHeaderProps) {
  const site = useSiteChrome();
  const scrolled = useSyncExternalStore(subscribe, isScrolled, serverSnapshot);
  return (
    <header
      data-slot="page-shell-header"
      data-print="hide"
      data-scrolled={scrolled ? "true" : undefined}
      className="sticky top-0 z-30 w-full min-w-0 border-b border-transparent bg-background/86 backdrop-blur-[14px] backdrop-saturate-140 transition-[border-color,box-shadow] duration-200 data-[scrolled=true]:border-border data-[scrolled=true]:shadow-card"
    >
      <div className={`${SHELL_CONTAINER} flex min-h-[72px] flex-wrap items-center gap-x-3 gap-y-2 py-3`}>
        <BrandMark name={site.brand} href="/" className="mr-auto" />
        {nav ? (
          <div
            data-slot="page-shell-nav"
            className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 sm:order-none sm:basis-auto sm:justify-end"
          >
            {nav}
          </div>
        ) : null}
        <ThemeToggle label={site.themeToggle} />
      </div>
    </header>
  );
}
