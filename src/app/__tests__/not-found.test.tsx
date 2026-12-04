// @vitest-environment jsdom
// The app's not-found page: inside the site frame, with the heading and a link home.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { withSiteChrome } from "@/components/templates/__tests__/site-chrome-fixture";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/does-not-exist" }));
// TEST ONLY copy stand-in: echoes the key.
vi.mock("@/lib/copy/copy", () => ({ copy: (key: string) => `TEST ONLY ${key}` }));

import NotFound from "../not-found";

afterEach(cleanup);

describe("NotFound", () => {
  it("renders the heading and a link to the start page inside the site header and footer", async () => {
    render(withSiteChrome(await NotFound()));
    const main = screen.getByRole("main");
    expect(within(main).getByRole("heading", { level: 1 }).textContent).toBe(
      "TEST ONLY site.not_found_heading",
    );
    const link = within(main).getByRole("link", { name: "TEST ONLY site.not_found_link" });
    expect(link.getAttribute("href")).toBe("/");
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("contentinfo")).toBeTruthy();
  });
});
