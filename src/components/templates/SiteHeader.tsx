"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";

import { BrandMark } from "@/components/atoms/BrandMark";
import { NavLink } from "@/components/atoms/NavLink";
import { ThemeToggle } from "@/components/atoms/ThemeToggle";
import { SignOutButton } from "@/components/organisms/SignOutButton";
import { signInHref } from "@/lib/auth/auth-links";
import type { SiteAccount } from "@/lib/site";

import { SHELL_CONTAINER } from "./shell-layout";
import { useSiteAccount, useSiteChrome } from "./SiteChrome";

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

/** The pages that are themselves the sign-in or sign-up form; the header offers no sign-in link there. */
const AUTH_PATHS = ["/sign-in", "/sign-up"];

/**
 * The account in the header. Signed in: a round initial avatar, the email (truncated, visible from
 * 640 px and read by assistive technology below that) and the sign-out control. Signed out: a
 * "Sign in" link that returns to the current page.
 */
function AccountNav({ account, pathname }: { account: SiteAccount; pathname: string | null }) {
  if (account.kind === "signed_out") {
    const next = pathname === null || pathname === "/" ? undefined : pathname;
    return (
      <div data-slot="site-account" data-state="signed-out" className="flex items-center">
        <NavLink href={signInHref(next)} compact>
          {account.signInLabel}
        </NavLink>
      </div>
    );
  }
  const initial = Array.from(account.email)[0]?.toUpperCase() ?? "";
  return (
    <div
      data-slot="site-account"
      data-state="signed-in"
      className="flex min-w-0 items-center gap-2"
    >
      {initial !== "" ? (
        <span
          data-slot="account-avatar"
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-mark text-sm font-bold text-on-accent"
        >
          {initial}
        </span>
      ) : null}
      <span
        data-slot="account-email"
        title={account.email}
        className="sr-only min-[640px]:not-sr-only min-[640px]:max-w-[16rem] min-[640px]:truncate min-[640px]:text-sm min-[640px]:text-muted-foreground"
      >
        {account.email}
      </span>
      <SignOutButton
        label={account.signOutLabel}
        action={account.signOutAction}
        className="h-11 px-4 text-[15px] font-[650]"
      />
    </div>
  );
}

/**
 * Sticky, see-through page header (app-shell-design R-HEADER): brand, the
 * page navigation, then the theme toggle. From 640 px one row. Below, the
 * navigation takes its own row under the brand and toggle, except when the
 * only navigation is the compact sign-in link: that stays on the first row
 * from 386 px (brand 214 + link 72 + toggle 44 + two 12 px gaps + 32 px
 * padding, measured in Chromium). If it still does not fit, flex-wrap moves
 * it down; the page never scrolls sideways. Without JavaScript the bar
 * renders without the scrolled background, border and shadow. Before the
 * page scrolls the bar is clear, so the page backdrop shows through it.
 */
export function SiteHeader({ nav }: SiteHeaderProps) {
  const site = useSiteChrome();
  const pathname = usePathname();
  const providedAccount = useSiteAccount();
  // The sign-in link is pointless on the sign-in and sign-up pages themselves.
  const account =
    providedAccount?.kind === "signed_out" && pathname !== null && AUTH_PATHS.includes(pathname)
      ? null
      : providedAccount;
  const scrolled = useSyncExternalStore(subscribe, isScrolled, serverSnapshot);
  // Only the short sign-in link: it fits on the first row on most phones.
  const signInOnly = !nav && account?.kind === "signed_out";
  return (
    <header
      data-slot="page-shell-header"
      data-print="hide"
      data-scrolled={scrolled ? "true" : undefined}
      className="sticky top-0 z-30 w-full min-w-0 border-b border-transparent bg-transparent transition-[border-color,box-shadow,background-color] duration-200 data-[scrolled=true]:border-border data-[scrolled=true]:bg-background/86 data-[scrolled=true]:shadow-card data-[scrolled=true]:backdrop-blur-[14px] data-[scrolled=true]:backdrop-saturate-140"
    >
      <div className={`${SHELL_CONTAINER} flex min-h-[72px] flex-wrap items-center gap-x-3 gap-y-2 py-3`}>
        <BrandMark name={site.brand} href="/" className="mr-auto" />
        {nav || account ? (
          <div
            data-slot="page-shell-nav"
            data-layout={signInOnly ? "inline" : undefined}
            className={
              signInOnly
                ? "order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 min-[386px]:order-none min-[386px]:basis-auto min-[386px]:justify-end"
                : "order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 sm:order-none sm:basis-auto sm:justify-end"
            }
          >
            {nav}
            {account ? <AccountNav account={account} pathname={pathname} /> : null}
          </div>
        ) : null}
        <ThemeToggle label={site.themeToggle} />
      </div>
    </header>
  );
}
