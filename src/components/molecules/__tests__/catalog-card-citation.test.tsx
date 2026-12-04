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
  takeLabel: "TEST ONLY take",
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

  it("the source chip comes before the title, and the citation label before the citation text", () => {
    render(<CatalogCard {...external} />);
    const chip = document.querySelector('[data-slot="external-label"]')!;
    const title = document.querySelector('[data-slot="card-title"]')!;
    expect(chip.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const label = screen.getByText("TEST ONLY cite");
    expect(label.tagName).toBe("DT");
    expect(label.nextElementSibling?.textContent).toContain("TEST ONLY citation text");
  });

  it("clamps the citation to three lines and offers a native details disclosure when a label is given", () => {
    const { rerender } = render(
      <CatalogCard {...external} citationExpandLabel="TEST ONLY show full" />,
    );
    const text = document.querySelector('[data-slot="citation-text"]')!;
    expect(text.className).toContain("line-clamp-3");
    const summary = screen.getByText("TEST ONLY show full");
    expect(summary.tagName).toBe("SUMMARY");
    expect(summary.parentElement?.tagName).toBe("DETAILS");
    rerender(<CatalogCard {...external} />);
    expect(document.querySelector("details")).toBeNull();
  });

  it("the DOI is a mono link and the license is a chip", () => {
    render(<CatalogCard {...external} />);
    const doi = screen.getByRole("link", { name: "10.0000/test-only-1" });
    expect(doi.parentElement?.className).toContain("font-mono");
    const license = screen.getByText("TEST ONLY license open");
    expect(license.parentElement?.className).toContain("rounded-full");
  });

  it("the call to take the scale links to /s/{token} and is the only scale link", () => {
    render(<CatalogCard {...external} doi={null} linkToken="tok" />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/s/tok");
    expect(links[0]!.textContent).toBe("TEST ONLY take");
    expect(links[0]!.className).toContain("rounded-full");
  });

  it("pins the take call and the response count in a footer at the card bottom", () => {
    render(<CatalogCard {...external} linkToken="tok" />);
    const footer = document.querySelector('[data-slot="catalog-card-footer"]')!;
    expect(footer.className).toContain("mt-auto");
    expect(footer.textContent).toContain("TEST ONLY take");
    expect(footer.textContent).toContain("TEST ONLY 3 of 10");
  });

  it("an app-built card shows its response count as a progress bar in the footer", () => {
    render(
      <CatalogCard
        {...base}
        sourceType="app_built"
        tier={1}
        tierLabel="TEST ONLY tier"
        badgeTemplate="TEST ONLY {rung}"
      />,
    );
    const footer = document.querySelector('[data-slot="catalog-card-footer"]')!;
    expect(footer.querySelector('[data-slot="progress-bar"]')).not.toBeNull();
    expect(footer.textContent).toContain("TEST ONLY 3 of 10");
  });

  it("the card text never contains the verification note", () => {
    const withNote = { ...external, verification_note: "TEST ONLY secret note" } as CatalogCardProps;
    render(<CatalogCard {...withNote} />);
    expect(document.body.textContent).not.toContain("TEST ONLY secret note");
  });
});
