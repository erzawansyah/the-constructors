import type { Metadata } from "next";
import { DM_Mono, Fraunces, Rethink_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { SiteChromeProvider } from "@/components/templates/SiteChrome";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { siteAccount } from "@/lib/copy/site-account";
import { siteChrome } from "@/lib/copy/site-chrome";
import { THEME_SCRIPT } from "@/lib/visual/theme-script";
import "./globals.css";

const rethink = Rethink_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-rethink",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  // No `weight` key: next/font rejects `axes` unless the weight is variable.
  axes: ["opsz", "SOFT", "WONK"],
  variable: "--font-fraunces",
  display: "swap",
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dm-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "The Constructors",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The site.* texts reach every page header and footer, error pages included.
  const site = await withConfigErrorSurfaced(() => siteChrome());
  // The signed-in email or the sign-in link, shown in every page header.
  const account = await withConfigErrorSurfaced(() => siteAccount(signOut));
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${rethink.variable} ${fraunces.variable} ${dmMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <SiteChromeProvider value={site} account={account}>
          {children}
        </SiteChromeProvider>
      </body>
    </html>
  );
}
