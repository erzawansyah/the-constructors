"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { SiteChromeTexts } from "@/lib/site";

const SiteChromeContext = createContext<SiteChromeTexts | null>(null);

/**
 * Holds the site chrome texts for the header and footer of every page. The
 * root layout reads them on the server (`siteChrome()`) and renders this
 * provider around all pages, so error pages (client components that cannot
 * read copy) get the same frame.
 */
export function SiteChromeProvider({ value, children }: { value: SiteChromeTexts; children: ReactNode }) {
  return <SiteChromeContext.Provider value={value}>{children}</SiteChromeContext.Provider>;
}

/** The site chrome texts; throws when no `SiteChromeProvider` is above the caller. */
export function useSiteChrome(): SiteChromeTexts {
  const value = useContext(SiteChromeContext);
  if (value === null) {
    throw new Error(
      "SiteChromeProvider is missing: the page header and footer need the site.* texts. " +
        "The root layout (src/app/layout.tsx) provides them; a test or sample must wrap the page in SiteChromeProvider.",
    );
  }
  return value;
}
