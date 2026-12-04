// @vitest-environment jsdom
/**
 * PageShell frame (app-shell-design R-SHELL, R-HEADER, R-FOOTER, R-OTHER-PAGES).
 * All texts are TEST ONLY.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: null as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { SOURCE_URL, type SiteAccount } from "@/lib/site";

import { PageErrorView } from "../PageErrorView";
import { PageShell } from "../PageShell";
import { TEST_SITE_CHROME, withSiteChrome } from "./site-chrome-fixture";

afterEach(() => {
  cleanup();
  window.scrollY = 0;
});

function renderShell(props: { header?: React.ReactNode; footer?: React.ReactNode } = {}) {
  return render(
    withSiteChrome(
      <PageShell header={props.header} footer={props.footer}>
        <p>TEST ONLY content</p>
      </PageShell>,
    ),
  );
}

describe("PageShell", () => {
  it("renders header, main and footer with their slots, the header and footer hidden in print", () => {
    const { container } = renderShell();
    const header = container.querySelector('[data-slot="page-shell-header"]');
    const main = container.querySelector('[data-slot="page-shell-main"]');
    const footer = container.querySelector('[data-slot="page-shell-footer"]');
    expect(header?.tagName).toBe("HEADER");
    expect(main?.tagName).toBe("MAIN");
    expect(footer?.tagName).toBe("FOOTER");
    expect(header?.getAttribute("data-print")).toBe("hide");
    expect(footer?.getAttribute("data-print")).toBe("hide");
    expect(within(main as HTMLElement).getByText("TEST ONLY content")).toBeTruthy();
    expect(container.querySelectorAll("main")).toHaveLength(1);
  });

  it("shows the brand linking home, then the page navigation, then the theme toggle", () => {
    renderShell({ header: <a href="/dashboard">TEST ONLY nav</a> });
    const header = screen.getByRole("banner");
    const brand = within(header).getByRole("link", { name: TEST_SITE_CHROME.brand });
    expect(brand.getAttribute("href")).toBe("/");
    const nav = within(header).getByRole("link", { name: "TEST ONLY nav" });
    const toggle = within(header).getByRole("button", { name: TEST_SITE_CHROME.themeToggle });
    const order = [brand, nav, toggle];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("renders no navigation slot when the page passes no header", () => {
    const { container } = renderShell();
    expect(container.querySelector('[data-slot="page-shell-nav"]')).toBeNull();
    expect(within(screen.getByRole("banner")).getAllByRole("link")).toHaveLength(1);
  });

  it("shows the brand and license line, the page footer, then the source link", () => {
    renderShell({ footer: <a href="/x">TEST ONLY footer link</a> });
    const footer = screen.getByRole("contentinfo");
    expect(footer.textContent).toContain(`${TEST_SITE_CHROME.brand} · ${TEST_SITE_CHROME.footerLicense}`);
    const links = within(footer).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["TEST ONLY footer link", TEST_SITE_CHROME.footerSource]);
    expect(links[1].getAttribute("href")).toBe(SOURCE_URL);
    expect(SOURCE_URL).toBe("https://github.com/erzawansyah/the-constructors");
    expect(footer.querySelector('[data-slot="brand-dots"]')?.getAttribute("aria-hidden")).toBe("true");
  });

  it("marks the header scrolled after the page scrolls and clears it at the top", () => {
    const { container } = renderShell();
    const header = container.querySelector('[data-slot="page-shell-header"]') as HTMLElement;
    expect(header.hasAttribute("data-scrolled")).toBe(false);
    act(() => {
      window.scrollY = 40;
      window.dispatchEvent(new Event("scroll"));
    });
    expect(header.getAttribute("data-scrolled")).toBe("true");
    act(() => {
      window.scrollY = 0;
      window.dispatchEvent(new Event("scroll"));
    });
    expect(header.hasAttribute("data-scrolled")).toBe(false);
  });

  it("renders the header without the scrolled state on the server", () => {
    const html = renderToStaticMarkup(withSiteChrome(<PageShell>TEST ONLY</PageShell>));
    expect(html).toContain('data-slot="page-shell-header"');
    expect(html).not.toContain("data-scrolled");
  });

  it("throws a clear error without SiteChromeProvider", () => {
    expect(() => renderToStaticMarkup(<PageShell>TEST ONLY</PageShell>)).toThrow(/SiteChromeProvider is missing/);
  });
});

describe("PageErrorView in the page frame", () => {
  it("shows the alert inside main with the site header and footer", () => {
    render(withSiteChrome(<PageErrorView error={new Error("TEST ONLY boom")} reset={() => {}} />));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("TEST ONLY boom");
    expect(alert.closest("main")).not.toBeNull();
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("contentinfo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("PageShell header account", () => {
  const signedIn = (action = vi.fn()): SiteAccount => ({
    kind: "signed_in",
    email: "test-only@example.test",
    signOutLabel: "TEST ONLY sign out",
    signOutAction: action,
  });
  const signedOut: SiteAccount = { kind: "signed_out", signInLabel: "TEST ONLY sign in" };

  function renderWith(account: SiteAccount | null, header?: React.ReactNode) {
    return render(
      withSiteChrome(
        <PageShell header={header}>
          <p>TEST ONLY content</p>
        </PageShell>,
        TEST_SITE_CHROME,
        account,
      ),
    );
  }

  it("shows no account element when the provider has no account", () => {
    const { container } = renderWith(null);
    expect(container.querySelector('[data-slot="site-account"]')).toBeNull();
  });

  it("signed in: a round initial avatar, the truncated email, then the sign-out control, after the page navigation and before the theme toggle", () => {
    const { container } = renderWith(signedIn(), <a href="/dashboard">TEST ONLY nav</a>);
    const header = screen.getByRole("banner");
    const account = container.querySelector('[data-slot="site-account"]') as HTMLElement;
    expect(account.getAttribute("data-state")).toBe("signed-in");
    const avatar = account.querySelector('[data-slot="account-avatar"]') as HTMLElement;
    expect(avatar.textContent).toBe("T");
    expect(avatar.getAttribute("aria-hidden")).toBe("true");
    expect(avatar.className).toContain("rounded-full");
    const email = account.querySelector('[data-slot="account-email"]') as HTMLElement;
    expect(email.textContent).toBe("test-only@example.test");
    // Hidden below 640 px for sighted users but still read by assistive technology; truncated above.
    expect(email.className).toContain("sr-only");
    expect(email.className).toContain("min-[640px]:not-sr-only");
    expect(email.className).toContain("min-[640px]:truncate");
    const out = within(header).getByRole("button", { name: "TEST ONLY sign out" });
    const navLink = within(header).getByRole("link", { name: "TEST ONLY nav" });
    const toggle = within(header).getByRole("button", { name: TEST_SITE_CHROME.themeToggle });
    const order = [navLink, avatar, email, out, toggle];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("the sign-out control runs the sign-out action once", async () => {
    const action = vi.fn();
    renderWith(signedIn(action));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY sign out" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  });

  it("signed out: a sign-in link and no sign-out control", () => {
    renderWith(signedOut);
    const header = screen.getByRole("banner");
    const link = within(header).getByRole("link", { name: "TEST ONLY sign in" });
    expect(link.getAttribute("href")).toBe("/sign-in");
    expect(within(header).queryByRole("button", { name: "TEST ONLY sign out" })).toBeNull();
  });

  it("signed out with no page navigation: the compact sign-in link stays on the first row from 386 px", () => {
    const { container } = renderWith(signedOut);
    const slot = container.querySelector('[data-slot="page-shell-nav"]') as HTMLElement;
    expect(slot.getAttribute("data-layout")).toBe("inline");
    expect(slot.className).toContain("min-[386px]:order-none");
    expect(slot.className).toContain("min-[386px]:basis-auto");
    // flex-wrap stays on, so a link that does not fit wraps instead of scrolling sideways.
    expect(slot.className).toContain("flex-wrap");
    const link = within(slot).getByRole("link", { name: "TEST ONLY sign in" });
    expect(link.getAttribute("data-compact")).toBe("true");
  });

  it("signed in or with page navigation: the navigation keeps its own row below 640 px", () => {
    const { container } = renderWith(signedIn(), <a href="/dashboard">TEST ONLY nav</a>);
    const slot = container.querySelector('[data-slot="page-shell-nav"]') as HTMLElement;
    expect(slot.getAttribute("data-layout")).toBeNull();
    expect(slot.className).toContain("basis-full");
    expect(slot.className).toContain("sm:basis-auto");
    expect(slot.className).not.toContain("min-[386px]");
  });

  it("the sign-in link returns to the current page", () => {
    nav.pathname = "/runs/abc";
    renderWith(signedOut);
    expect(screen.getByRole("link", { name: "TEST ONLY sign in" }).getAttribute("href")).toBe(
      "/sign-in?next=%2Fruns%2Fabc",
    );
  });

  it.each(["/sign-in", "/sign-up"])("no sign-in link on %s, and no empty navigation slot", (path) => {
    nav.pathname = path;
    const { container } = renderWith(signedOut);
    expect(screen.queryByRole("link", { name: "TEST ONLY sign in" })).toBeNull();
    expect(container.querySelector('[data-slot="page-shell-nav"]')).toBeNull();
  });
});
