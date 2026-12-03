// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CatalogCard, type CatalogCardProps } from "../CatalogCard";

afterEach(cleanup);

const base = {
  name: "TEST ONLY scale",
  responseCount: 3,
  normsTarget: 10,
  countTemplate: "TEST ONLY {count} of {target}",
};

const external: CatalogCardProps = {
  ...base,
  sourceType: "external",
  externalLabel: "TEST ONLY external",
  citation: "TEST ONLY citation text",
  doi: "10.0000/test-only-1",
  licenseText: "TEST ONLY license open",
  citationLabel: "TEST ONLY cite",
  doiLabel: "TEST ONLY doi",
  licenseLabel: "TEST ONLY license",
};

describe("CatalogCard citation line", () => {
  it("an external card shows citation, DOI link and license text", () => {
    render(<CatalogCard {...external} />);
    const line = document.querySelector('[data-slot="citation-line"]')!;
    expect(line.textContent).toContain("TEST ONLY citation text");
    expect(line.textContent).toContain("TEST ONLY license open");
    expect(screen.getByRole("link", { name: "10.0000/test-only-1" })).toBeTruthy();
  });

  it("the DOI link points to doi.org, opens in a new tab and has rel noopener noreferrer", () => {
    render(<CatalogCard {...external} />);
    const link = screen.getByRole("link", { name: "10.0000/test-only-1" });
    expect(link.getAttribute("href")).toBe("https://doi.org/10.0000/test-only-1");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("a DOI that is not DOI-shaped renders as text", () => {
    render(<CatalogCard {...external} doi="TEST ONLY not a doi" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("TEST ONLY not a doi")).toBeTruthy();
  });

  it("a null citation or doi omits that part", () => {
    render(<CatalogCard {...external} citation={null} doi={null} />);
    const line = document.querySelector('[data-slot="citation-line"]')!;
    expect(line.textContent).not.toContain("TEST ONLY cite");
    expect(line.textContent).not.toContain("TEST ONLY doi");
    expect(line.textContent).toContain("TEST ONLY license open");
  });

  it("an app-built card shows no citation line", () => {
    render(
      <CatalogCard
        {...base}
        sourceType="app_built"
        tier={1}
        tierLabel="TEST ONLY tier"
        badgeTemplate="TEST ONLY {rung}"
      />,
    );
    expect(document.querySelector('[data-slot="citation-line"]')).toBeNull();
  });

  it("no link to take the scale when linkToken is null", () => {
    render(<CatalogCard {...external} doi={null} linkToken={null} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("the card text never contains the verification note", () => {
    const withNote = { ...external, verification_note: "TEST ONLY secret note" } as CatalogCardProps;
    render(<CatalogCard {...withNote} />);
    expect(document.body.textContent).not.toContain("TEST ONLY secret note");
  });
});
