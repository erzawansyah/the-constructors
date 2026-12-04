/** Public repository of The Constructors, linked from the footer of every page (app-shell-design R-FOOTER). */
export const SOURCE_URL = "https://github.com/erzawansyah/the-constructors";

/** The site chrome texts every page shows (header, theme toggle, footer), from the `site.*` copy keys. */
export type SiteChromeTexts = {
  brand: string;
  themeToggle: string;
  footerLicense: string;
  footerSource: string;
};

/**
 * The account shown in the page header, read once by the root layout from the session. Absent
 * (null) when the session could not be read; the header then shows no account element.
 */
export type SiteAccount =
  | {
      kind: "signed_in";
      email: string;
      /** `auth.sign_out_button`. */
      signOutLabel: string;
      /** The sign-out server action. */
      signOutAction: () => void | Promise<void>;
    }
  | {
      kind: "signed_out";
      /** `auth.sign_in_button`. */
      signInLabel: string;
    };
