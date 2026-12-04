/**
 * TEST ONLY site chrome texts and a wrapper, for tests that render the real
 * PageShell or PageErrorView (the root layout provides the real texts).
 */
import type { ReactNode } from "react";

import type { SiteAccount, SiteChromeTexts } from "@/lib/site";

import { SiteChromeProvider } from "../SiteChrome";

export const TEST_SITE_CHROME: SiteChromeTexts = {
  brand: "TEST ONLY brand",
  themeToggle: "TEST ONLY dark mode",
  footerLicense: "TEST ONLY license",
  footerSource: "TEST ONLY source code",
};

export function withSiteChrome(
  node: ReactNode,
  value: SiteChromeTexts = TEST_SITE_CHROME,
  account: SiteAccount | null = null,
) {
  return (
    <SiteChromeProvider value={value} account={account}>
      {node}
    </SiteChromeProvider>
  );
}
