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
