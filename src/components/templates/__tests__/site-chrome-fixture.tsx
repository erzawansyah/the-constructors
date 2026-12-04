/**
 * TEST ONLY site chrome texts and a wrapper, for tests that render the real
 * PageShell or PageErrorView (the root layout provides the real texts).
 */
import type { ReactNode } from "react";

import type { SiteChromeTexts } from "@/lib/site";

import { SiteChromeProvider } from "../SiteChrome";

export const TEST_SITE_CHROME: SiteChromeTexts = {
  brand: "TEST ONLY brand",
  themeToggle: "TEST ONLY dark mode",
  footerLicense: "TEST ONLY license",
  footerSource: "TEST ONLY source code",
};

export function withSiteChrome(node: ReactNode, value: SiteChromeTexts = TEST_SITE_CHROME) {
  return <SiteChromeProvider value={value}>{node}</SiteChromeProvider>;
}
