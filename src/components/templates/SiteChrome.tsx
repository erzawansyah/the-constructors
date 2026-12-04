"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { SiteAccount, SiteChromeTexts } from "@/lib/site";

const SiteChromeContext = createContext<SiteChromeTexts | null>(null);
const SiteAccountContext = createContext<SiteAccount | null>(null);

/**
 * Holds the site chrome texts for the header and footer of every page, and the account the header
 * shows. The root layout reads both on the server (`siteChrome()`, `siteAccount()`) and renders
 * this provider around all pages, so error pages (client components that cannot read copy) get the
 * same frame. Without an `account` the header shows no account element.
 */
export function SiteChromeProvider({
  value,
  account = null,
  children,
}: {
  value: SiteChromeTexts;
  account?: SiteAccount | null;
  children: ReactNode;
}) {
  return (
    <SiteChromeContext.Provider value={value}>
      <SiteAccountContext.Provider value={account}>{children}</SiteAccountContext.Provider>
    </SiteChromeContext.Provider>
  );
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

/** The header account, or null when the provider was given none. */
export function useSiteAccount(): SiteAccount | null {
  return useContext(SiteAccountContext);
}
