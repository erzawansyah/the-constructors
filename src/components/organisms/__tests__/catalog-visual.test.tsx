// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CatalogSection } from "../CatalogSection";

afterEach(cleanup);

const base = {
  name: "TEST ONLY scale",
  responseCount: 3,
  normsTarget: 50,
  countTemplate: "{count} / {target}",
  takeLabel: "TEST ONLY take",
};
const appBuilt = {
  ...base,
  sourceType: "app_built" as const,
  tier: 2,
  tierLabel: "TEST ONLY label",
  badgeTemplate: "Rung {rung} {label}",
};
const external = { ...base, sourceType: "external" as const, externalLabel: "TEST ONLY ext" };

describe("CatalogSection and CatalogCard visual changes", () => {
  it("shows a LadderGauge on an app-built card and none on an external card", () => {
    const { container } = render(
      <CatalogSection cards={[appBuilt, external]} emptyText="E" />,
    );
    const cards = container.querySelectorAll("[data-slot=catalog-card]");
    expect(cards[0].querySelector("[data-slot=ladder-gauge]")).not.toBeNull();
    expect(cards[1].querySelector("[data-slot=ladder-gauge]")).toBeNull();
  });

  it("renders the heading when given and not otherwise", () => {
    const { container } = render(
      <CatalogSection heading="TEST ONLY heading" cards={[]} emptyText="E" />,
    );
    expect(container.querySelector("h2")?.textContent).toBe("TEST ONLY heading");
    cleanup();
    expect(render(<CatalogSection cards={[]} emptyText="E" />).container.querySelector("h2")).toBeNull();
  });
});

describe("CatalogSection heading row (app-shell-design R-CATALOG)", () => {
  it("puts the aside on the heading row after the h2, and the region is named by the heading", () => {
    const { container, getByRole } = render(
      <CatalogSection
        heading="TEST ONLY heading"
        aside={<form role="search" data-testid="aside" />}
        cards={[]}
        emptyText="TEST ONLY empty"
      />,
    );
    const row = container.querySelector("[data-slot=catalog-heading-row]");
    expect(row?.querySelector("h2")?.textContent).toBe("TEST ONLY heading");
    const aside = row?.querySelector("[data-testid=aside]");
    expect(aside).not.toBeNull();
    expect(row?.querySelector("h2")?.nextElementSibling).toBe(aside);
    expect(getByRole("region", { name: "TEST ONLY heading" })).toBeTruthy();
  });

  it("shows the empty state muted and the error in the dropped colour with role alert, both in the dashed box", () => {
    const { container } = render(<CatalogSection cards={[]} emptyText="TEST ONLY empty" />);
    const empty = container.querySelector("[data-slot=catalog-empty]");
    expect(empty?.textContent).toBe("TEST ONLY empty");
    expect(empty?.className).toContain("text-muted-foreground");
    expect(empty?.className).toContain("border-dashed");
    cleanup();
    const failed = render(
      <CatalogSection cards={[]} emptyText="TEST ONLY empty" error errorText="TEST ONLY error" />,
    ).container.querySelector("[data-slot=catalog-error]");
    expect(failed?.getAttribute("role")).toBe("alert");
    expect(failed?.textContent).toBe("TEST ONLY error");
    expect(failed?.className).toContain("text-dropped");
    expect(failed?.className).toContain("border-dashed");
  });
});
