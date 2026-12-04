// @vitest-environment jsdom
/**
 * PageShell frame (app-shell-design R-SHELL, R-HEADER, R-FOOTER, R-OTHER-PAGES).
 * All texts are TEST ONLY.
 */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { SOURCE_URL } from "@/lib/site";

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
