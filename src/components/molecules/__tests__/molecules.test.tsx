// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogCard } from "../CatalogCard";
import { DimensionFeedback } from "../DimensionFeedback";
import { LikertScale } from "../LikertScale";
import { ProgressBar } from "../ProgressBar";
import { RoleToggle } from "../RoleToggle";
import { ShareLinkRow } from "../ShareLinkRow";
import { splitTemplate } from "../template-segments";
import { TemplateText } from "../TemplateText";
import { ValidityLadderFull } from "../ValidityLadderFull";

// All sample texts below are TEST ONLY; real text comes from copy-text.yaml.
afterEach(cleanup);

const RUNGS = { 0: "L0", 1: "L1", 2: "L2", 3: "L3", 4: "L4", 5: "L5" } as const;

describe("ValidityLadderFull (Requirements 3.5, 3.6)", () => {
  it("lists rungs 5 to 1 in order with the human gate between rung 4 and rung 3", () => {
    const { container } = render(
      <ValidityLadderFull tier={3} rungLabels={RUNGS} humanGate="GATE" disclaimer="DISC" />,
    );
    const items = Array.from(container.querySelectorAll("ol > li"));
    const order = items.map((li) =>
      li.getAttribute("data-slot") === "validity-human-gate"
        ? "gate"
        : li.getAttribute("data-rung"),
    );
    expect(order).toEqual(["5", "4", "gate", "3", "2", "1"]);
    expect(items[2].textContent).toBe("GATE");
    expect(container.querySelector('[aria-current="step"]')?.getAttribute("data-rung")).toBe("3");
    expect(screen.getByText("DISC")).toBeTruthy();
  });

  it("marks no rung for tier 0 and throws for an invalid tier", () => {
    const { container } = render(
      <ValidityLadderFull tier={0} rungLabels={RUNGS} humanGate="GATE" disclaimer="DISC" />,
    );
    expect(container.querySelector("[aria-current]")).toBeNull();
    cleanup();
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() =>
      render(<ValidityLadderFull tier={6} rungLabels={RUNGS} humanGate="G" disclaimer="D" />),
    ).toThrow(/6/);
    vi.restoreAllMocks();
  });
});

describe("CatalogCard (Requirements 3.11, 5.4)", () => {
  const base = {
    name: "Test scale",
    responseCount: 7,
    normsTarget: 100,
    countTemplate: "{count} of {target} answers",
    takeLabel: "TEST ONLY take",
  };

  it("external variant shows the external label and no ladder badge", () => {
    const { container } = render(
      <CatalogCard {...base} sourceType="external" externalLabel="EXTERNAL" />,
    );
    expect(screen.getByText("EXTERNAL")).toBeTruthy();
    expect(container.querySelector('[data-slot="tier-badge"]')).toBeNull();
    expect(container.textContent).not.toMatch(/Rung/);
  });

  it("app-built variant shows the badge and counts in MonoNumber", () => {
    const { container } = render(
      <CatalogCard
        {...base}
        sourceType="app_built"
        tier={2}
        tierLabel="LBL"
        badgeTemplate="Rung {rung} · {label}"
      />,
    );
    expect(container.textContent).toContain("Rung 2 · LBL");
    expect(container.textContent).toContain("7 of 100 answers");
    expect(container.querySelector('[data-slot="external-label"]')).toBeNull();
    const mono = Array.from(container.querySelectorAll('[data-slot="mono-number"]')).map(
      (el) => el.textContent,
    );
    expect(mono).toEqual(expect.arrayContaining(["7", "100"]));
  });

  it("links to /s/{token} only when a token is given", () => {
    const { container, rerender } = render(
      <CatalogCard {...base} sourceType="external" externalLabel="E" linkToken="a b" />,
    );
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/s/a%20b");
    rerender(<CatalogCard {...base} sourceType="external" externalLabel="E" linkToken={null} />);
    expect(container.querySelector("a")).toBeNull();
  });
});

describe("LikertScale (Requirement 8.2)", () => {
  const options = [
    { value: 1, label: "Never" },
    { value: 2, label: "Sometimes" },
    { value: 5, label: "Always" },
  ];

  it("reports the numeric value, not the label", () => {
    const onSelect = vi.fn();
    render(<LikertScale options={options} selected={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("radio", { name: "Always" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(5);
  });

  it("makes the whole tile clickable: clicking the label text selects the option once", () => {
    const onSelect = vi.fn();
    const { container } = render(<LikertScale options={options} selected={null} onSelect={onSelect} />);
    const tiles = container.querySelectorAll('[data-slot="likert-tile"]');
    expect(tiles).toHaveLength(3);
    fireEvent.click(screen.getByText("Sometimes"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(2);
    // Each tile is the label of exactly one radio, which keeps the option text as its name.
    expect(tiles[2]!.querySelectorAll('[role="radio"]')).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Always" })).toBeTruthy();
  });

  it("shows the selected option as checked and every label", () => {
    render(<LikertScale options={options} selected={2} onSelect={() => { }} />);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Sometimes" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("radio", { name: "Never" }).getAttribute("aria-checked")).toBe(
      "false",
    );
  });
});

describe("RoleToggle (Requirements 4.1, 4.2)", () => {
  it("offers both roles and reports the chosen one", () => {
    const onChange = vi.fn();
    render(
      <RoleToggle
        value={null}
        onChange={onChange}
        labels={{ scientist: "Sci", business: "Biz" }}
      />,
    );
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    fireEvent.click(screen.getByRole("radio", { name: "Biz" }));
    expect(onChange).toHaveBeenCalledWith("business");
  });

  it("clicking the description or the tile padding selects the role, once, and keeps the radio semantics", () => {
    const onChange = vi.fn();
    const { container } = render(
      <RoleToggle
        value={null}
        onChange={onChange}
        labels={{ scientist: "Sci", business: "Biz" }}
        descriptions={{ scientist: "TEST ONLY sci description", business: "TEST ONLY biz description" }}
      />,
    );
    fireEvent.click(screen.getByText("TEST ONLY biz description"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith("business");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Biz" }));
    fireEvent.click(container.querySelectorAll('[data-slot="role-tile"]')[0]!);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith("scientist");
    // The radio and its label still select once each.
    fireEvent.click(screen.getByText("Biz"));
    expect(onChange).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("radio", { name: "Sci" }));
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(screen.getAllByRole("radio").every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
  });
});

describe("ProgressBar (Requirements 8.3, 9.15)", () => {
  const props = {
    template: "Item {current} of {total}",
    templateName: "respondent.progress_template",
    placeholders: { current: "current", total: "total" },
  };

  it("fills the template with both numbers in MonoNumber", () => {
    const { container } = render(<ProgressBar {...props} current={3} total={12} />);
    expect(container.querySelector("p")?.textContent).toBe("Item 3 of 12");
    expect(container.querySelectorAll('[data-slot="mono-number"]')).toHaveLength(2);
  });

  it("caps the bar at full and rejects a non-positive total", () => {
    const { container } = render(<ProgressBar {...props} current={20} total={10} />);
    // ui/progress does not forward `value` to the root; the indicator offset shows the fill.
    const full = container.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(full.style.transform).toBe("translateX(0%)");
    cleanup();
    const half = render(<ProgressBar {...props} current={5} total={10} />).container.querySelector(
      '[data-slot="progress-indicator"]',
    ) as HTMLElement;
    expect(half.style.transform).toBe("translateX(-50%)");
    cleanup();
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() => render(<ProgressBar {...props} current={1} total={0} />)).toThrow(/total/);
    vi.restoreAllMocks();
  });
});

describe("ShareLinkRow (Requirement 11.4)", () => {
  const labels = {
    active: "ACTIVE",
    inactive: "INACTIVE",
    useCount: "Uses",
    expiresAt: "Expires",
    maxUses: "Max",
    notSet: "NOT SET",
  };

  it("shows url, status, use count and max uses", () => {
    const { container } = render(
      <ShareLinkRow
        url="https://example.test/s/tok"
        active={true}
        useCount={4}
        expiresAt="2030-01-02T03:04:05Z"
        maxUses={10}
        labels={labels}
      />,
    );
    expect(screen.getByText("https://example.test/s/tok")).toBeTruthy();
    expect(screen.getByText("ACTIVE")).toBeTruthy();
    expect(screen.getByText("4").getAttribute("data-slot")).toBe("mono-number");
    expect(screen.getByText("10").getAttribute("data-slot")).toBe("mono-number");
    // Date text format is not asserted (changing in task 9.3); only the machine value.
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe("2030-01-02T03:04:05Z");
  });

  it("shows the not-set text for null expiry and max uses, and the inactive status", () => {
    const { container } = render(
      <ShareLinkRow
        url="https://example.test/s/x"
        active={false}
        useCount={0}
        expiresAt={null}
        maxUses={null}
        labels={labels}
      />,
    );
    expect(screen.getAllByText("NOT SET")).toHaveLength(2);
    expect(screen.getByText("INACTIVE")).toBeTruthy();
    expect(container.querySelector("time")).toBeNull();
  });
});

describe("DimensionFeedback (Requirements 9.9–9.11)", () => {
  it("tier 1 shows the own mean and tier text with no percentile", () => {
    const { container } = render(
      <DimensionFeedback dimensionName="Dim A" tier={1} ownMean={3.4} tierText="OWN TEXT" />,
    );
    expect(screen.getByText("Dim A")).toBeTruthy();
    expect(screen.getByText("3.4").getAttribute("data-slot")).toBe("mono-number");
    expect(screen.getByText("OWN TEXT")).toBeTruthy();
    expect(container.textContent).not.toMatch(/percentile/i);
  });

  it("tiers 2 and 3 fill the percentile and count templates", () => {
    const { container } = render(
      <DimensionFeedback
        dimensionName="Dim B"
        tier={3}
        percentile={72}
        percentileTemplate="{dimension} is at {percentile}"
        comparisonCount={250}
        tierTemplate="Compared with {count} people"
      />,
    );
    const paragraphs = Array.from(container.querySelectorAll("p")).map((p) => p.textContent);
    expect(paragraphs).toEqual(["Dim B is at 72", "Compared with 250 people"]);
    expect(container.querySelectorAll('[data-slot="mono-number"]')).toHaveLength(2);
  });
});

describe("splitTemplate and TemplateText (Requirements 5.5, 9.14)", () => {
  it("splits into ordered text and placeholder segments", () => {
    expect(splitTemplate("t", "a {x} b {y}", ["x", "y"])).toEqual([
      { kind: "text", text: "a " },
      { kind: "placeholder", name: "x" },
      { kind: "text", text: " b " },
      { kind: "placeholder", name: "y" },
    ]);
    expect(splitTemplate("t", "plain", [])).toEqual([{ kind: "text", text: "plain" }]);
    expect(splitTemplate("t", "", [])).toEqual([]);
  });

  it("throws naming the template and placeholder when no value is supplied", () => {
    expect(() => splitTemplate("copy.key", "hi {missing}", ["other"])).toThrow(
      /copy\.key.*\{missing\}/,
    );
  });

  it("TemplateText renders values in place and throws on a missing value", () => {
    const { container } = render(
      <p>
        <TemplateText templateName="k" template="1 {a} 2 {b}" values={{ a: "A", b: <b>B</b> }} />
      </p>,
    );
    expect(container.textContent).toBe("1 A 2 B");
    cleanup();
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() =>
      render(<TemplateText templateName="k" template="{a}" values={{}} />),
    ).toThrow(/\{a\}/);
    vi.restoreAllMocks();
  });
});
