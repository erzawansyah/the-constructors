import "server-only";
/**
 * Reads the site chrome texts (`site.*`) for the root layout, which hands them
 * to the header and footer through `SiteChromeProvider` (app-shell-design).
 * A null or empty key throws `ConfigError` naming it, like every copy read.
 */
import type { SiteChromeTexts } from "@/lib/site";
import { copy } from "./copy";

export function siteChrome(): SiteChromeTexts {
  return {
    brand: copy("site.brand"),
    themeToggle: copy("site.theme_toggle"),
    footerLicense: copy("site.footer_license"),
    footerSource: copy("site.footer_source"),
  };
}
