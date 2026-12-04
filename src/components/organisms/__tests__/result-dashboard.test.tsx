// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DimensionFeedbackProps } from "@/components/molecules/DimensionFeedback";
import { CatalogSection } from "../CatalogSection";
import { DashboardList } from "../DashboardList";
import { ResultView, type ResultViewProps } from "../ResultView";
import { ScaleDetail, type ScaleDetailProps } from "../ScaleDetail";
import { ShareButton } from "../ShareButton";
import { ShareLinkManager, type ShareLinkManagerProps } from "../ShareLinkManager";

// All sample texts below are TEST ONLY; real text comes from copy-text.yaml.
afterEach(cleanup);

const NORMS = { count: 7, target: 50, template: "Norms {count} of {target}" };
const SHARE = { url: "/s/tok", label: "SHARE-LABEL", confirmText: "SHARE-DONE" };

const TIER1: DimensionFeedbackProps = {
  dimensionName: "Dim A",
  tier: 1,
  ownMean: 3.5,
  tierText: "TIER1-TEXT",
};

function variants(disclaimer: string): Record<string, ResultViewProps> {
  return {
    scores: {
      disclaimer,
      body: { kind: "scores", sections: [TIER1], normsProgress: NORMS, share: SHARE },
    },
    hidden: {
      disclaimer,
      body: { kind: "hidden", thankYou: "THANKS", normsProgress: NORMS, share: SHARE },
    },
    feedback_error: {
      disclaimer,
      body: { kind: "feedback_error", savedError: "SAVED-ERR" },
    },
  };
}

describe("ResultView (Requirements 9.21, 9.22)", () => {
  for (const [kind, props] of Object.entries(variants("DISCLAIMER-TEXT"))) {
    it(`renders the disclaimer as the first block for ${kind}`, () => {
      const { container } = render(<ResultView {...props} />);
      const root = container.querySelector('[data-slot="result-view"]');
      expect(root?.firstElementChild?.textContent).toBe("DISCLAIMER-TEXT");
      expect(root?.firstElementChild?.getAttribute("data-slot")).toBe("disclaimer-text");
    });
  }

  it("renders no number and no share control for feedback_error", () => {
    const { container } = render(<ResultView {...variants("D").feedback_error} />);
    expect(screen.getByRole("alert").textContent).toBe("SAVED-ERR");
    expect(container.querySelector('[data-slot="mono-number"]')).toBeNull();
    expect(container.querySelector('[data-slot="share-button"]')).toBeNull();
    expect(container.querySelector('[data-slot="progress-bar"]')).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders scores with norms progress and the share control", () => {
    const { container } = render(<ResultView {...variants("D").scores} />);
    expect(container.querySelector('[data-slot="dimension-feedback"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="progress-bar"]')?.textContent).toContain(
      "Norms 7 of 50",
    );
    expect(screen.getByRole("button", { name: "SHARE-LABEL" })).toBeTruthy();
  });

  it("renders the thank-you text for hidden results, without section scores", () => {
    const { container } = render(<ResultView {...variants("D").hidden} />);
    expect(screen.getByText("THANKS")).toBeTruthy();
    expect(container.querySelector('[data-slot="dimension-feedback"]')).toBeNull();
    expect(screen.getByRole("button", { name: "SHARE-LABEL" })).toBeTruthy();
  });

  it("omits the share control when share is null", () => {
    const { container } = render(
      <ResultView
        disclaimer="D"
        body={{ kind: "hidden", thankYou: "T", normsProgress: NORMS, share: null }}
      />,
    );
    expect(container.querySelector('[data-slot="share-button"]')).toBeNull();
  });

  for (const name of ["__proto__", "constructor"]) {
    it(`renders a dimension named ${JSON.stringify(name)} at every tier`, () => {
      const sections: DimensionFeedbackProps[] = [
        { dimensionName: name, tier: 1, ownMean: 2, tierText: "T1" },
        {
          dimensionName: name,
          tier: 2,
          percentile: 61,
          percentileTemplate: "Dim {dimension} at {percentile}",
          comparisonCount: 12,
          tierTemplate: "Against {count}",
        },
        {
          dimensionName: name,
          tier: 3,
          percentile: 40,
          percentileTemplate: "Dim {dimension} at {percentile}",
          comparisonCount: 99,
          tierTemplate: "Against {count}",
        },
      ];
      const { container } = render(
        <ResultView
          disclaimer="D"
          body={{ kind: "scores", sections, normsProgress: NORMS, share: null }}
        />,
      );
      const blocks = Array.from(container.querySelectorAll('[data-slot="dimension-feedback"]'));
      expect(blocks).toHaveLength(3);
      for (const block of blocks) {
        expect(block.querySelector("h2")?.textContent).toBe(name);
      }
      expect(blocks[1].textContent).toContain(`Dim ${name} at 61`);
      expect(blocks[1].textContent).toContain("Against 12");
      expect(blocks[2].textContent).toContain(`Dim ${name} at 40`);
      expect(blocks[2].textContent).toContain("Against 99");
    });
  }
});

describe("ShareButton (Requirements 9.17–9.20)", () => {
  it("copies the full URL for a path and shows the confirmation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ShareButton {...SHARE} />);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "SHARE-LABEL" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("SHARE-DONE"));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/tok`);
  });

  it("copies an absolute URL unchanged", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ShareButton {...SHARE} url="https://example.test/s/x" />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://example.test/s/x"));
  });
});

describe("DashboardList (Requirements 10.1–10.3)", () => {
  const statusLabels = { draft: "S-DRAFT", published: "S-PUB", archived: "S-ARCH" };
  const rungLabels = { "0": "R0", "1": "R1", "2": "R2", "3": "R3", "4": "R4", "5": "R5" };

  it("renders only the empty text for no scales", () => {
    const { container } = render(
      <DashboardList
        scales={[]}
        statusLabels={statusLabels}
        emptyText="EMPTY-TEXT"
        rungLabels={rungLabels}
        badgeTemplate="Rung {rung} {label}"
      />,
    );
    expect(container.textContent).toBe("EMPTY-TEXT");
    expect(container.querySelector("ul")).toBeNull();
  });

  it("renders status, link, and a badge only when validityTier is not null", () => {
    const { container } = render(
      <DashboardList
        scales={[
          { id: "a/b", name: "Scale A", status: "published", validityTier: 3 },
          { id: "c", name: "Scale C", status: "draft", validityTier: null },
        ]}
        statusLabels={statusLabels}
        emptyText="EMPTY-TEXT"
        rungLabels={rungLabels}
        badgeTemplate="Rung {rung} {label}"
      />,
    );
    const rows = container.querySelectorAll("li");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("S-PUB");
    expect(rows[0].textContent).toContain("Rung 3 R3");
    expect(rows[0].querySelector("a")?.getAttribute("href")).toBe("/dashboard/scales/a%2Fb");
    expect(rows[1].textContent).toContain("S-DRAFT");
    expect(rows[1].textContent).not.toContain("Rung");
  });

  it("throws when a status label is missing", () => {
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() =>
      render(
        <DashboardList
          scales={[{ id: "a", name: "A", status: "archived", validityTier: null }]}
          statusLabels={{ draft: "x" } as never}
          emptyText="E"
          rungLabels={rungLabels}
          badgeTemplate="{rung} {label}"
        />,
      ),
    ).toThrow(/status label.*archived/);
    vi.restoreAllMocks();
  });

  it("does not resolve inherited keys as rung labels", () => {
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() =>
      render(
        <DashboardList
          scales={[{ id: "a", name: "A", status: "draft", validityTier: 2 }]}
          statusLabels={statusLabels}
          emptyText="E"
          rungLabels={{}}
          badgeTemplate="{rung} {label}"
        />,
      ),
    ).toThrow(/rung label/);
    vi.restoreAllMocks();
  });
});

describe("ShareLinkManager (Requirements 11.1–11.7)", () => {
  const rowLabels = {
    active: "ACTIVE",
    inactive: "INACTIVE",
    useCount: "USES",
    expiresAt: "EXPIRES",
    maxUses: "MAX",
    notSet: "NOT-SET",
  };
  function props(overrides: Partial<ShareLinkManagerProps>): ShareLinkManagerProps {
    return {
      scaleId: "scale-1",
      published: true,
      links: [],
      createAction: async () => ({ status: "idle" }),
      needsPublishedText: "NEEDS-PUBLISHED",
      createLabel: "CREATE-LINK",
      errorText: "CREATE-ERR",
      rowLabels,
      ...overrides,
    };
  }

  it("shows no create control for an unpublished scale, only the needs-published text", () => {
    const { container } = render(<ShareLinkManager {...props({ published: false })} />);
    expect(screen.getByText("NEEDS-PUBLISHED")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector('input[name="scale_id"]')).toBeNull();
  });

  it("shows the create control and scale_id for a published scale", () => {
    const { container } = render(<ShareLinkManager {...props({})} />);
    expect(screen.getByRole("button", { name: "CREATE-LINK" })).toBeTruthy();
    expect(screen.queryByText("NEEDS-PUBLISHED")).toBeNull();
    expect(container.querySelector('input[name="scale_id"]')?.getAttribute("value")).toBe(
      "scale-1",
    );
  });

  it("lists existing links with their fields", () => {
    const { container } = render(
      <ShareLinkManager
        {...props({
          links: [
            { url: "https://x.test/s/a", active: true, useCount: 4, expiresAt: null, maxUses: 10 },
            {
              url: "https://x.test/s/b",
              active: false,
              useCount: 0,
              expiresAt: "2030-01-15T00:00:00Z",
              maxUses: null,
            },
          ],
        })}
      />,
    );
    const rows = container.querySelectorAll('[data-slot="share-link-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("https://x.test/s/a");
    expect(rows[0].textContent).toContain("ACTIVE");
    expect(rows[0].textContent).toContain("NOT-SET");
    expect(rows[1].textContent).toContain("INACTIVE");
    expect(rows[1].textContent).toContain("Jan 15, 2030");
  });

  it("shows the error text after a failed create", async () => {
    render(
      <ShareLinkManager {...props({ createAction: async () => ({ status: "error" }) })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "CREATE-LINK" }));
    await waitFor(() => expect(screen.getByText("CREATE-ERR")).toBeTruthy());
  });
});

describe("CatalogSection (Requirements 5.1, 5.8, 5.9)", () => {
  const card = {
    sourceType: "external" as const,
    name: "Card One",
    responseCount: 3,
    normsTarget: 50,
    countTemplate: "{count} / {target}",
    externalLabel: "EXT",
    takeLabel: "TEST ONLY take",
  };

  it("renders the empty text for no cards", () => {
    const { container } = render(<CatalogSection cards={[]} emptyText="CAT-EMPTY" />);
    expect(container.textContent).toBe("CAT-EMPTY");
  });

  it("renders the error text with role alert and no cards", () => {
    render(<CatalogSection cards={[card]} emptyText="E" error errorText="CAT-ERR" />);
    expect(screen.getByRole("alert").textContent).toBe("CAT-ERR");
    expect(screen.queryByText("Card One")).toBeNull();
  });

  it("throws when error is set without errorText", () => {
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() => render(<CatalogSection cards={[]} emptyText="E" error />)).toThrow(/errorText/);
    vi.restoreAllMocks();
  });

  it("renders one item per card", () => {
    const { container } = render(
      <CatalogSection cards={[card, { ...card, name: "Card Two" }]} emptyText="E" />,
    );
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(screen.getByText("Card Two")).toBeTruthy();
  });
});

describe("ScaleDetail (Requirements 10.4–10.7)", () => {
  const scale: ScaleDetailProps["scale"] = {
    name: "Scale Name",
    constructName: "Construct Name",
    dimensions: ["__proto__", "constructor"],
    items: [
      { id: "__proto__", text: "Item one", dimension: "__proto__" },
      { id: "constructor", text: "Item two", dimension: "constructor" },
    ],
    responseFormat: {
      options: [
        { value: 1, label: "LOW" },
        { value: 2, label: "HIGH" },
      ],
    },
    status: "published",
    statusLabel: "S-PUB",
    dataPolicy: "anonymous",
    hideResults: false,
    responseCount: 8,
    validityTier: 2,
    creatorRole: "scientist",
  };
  const base = {
    ladderLabels: {
      rungLabels: { 0: "L0", 1: "L1", 2: "L2", 3: "L3", 4: "L4", 5: "L5" } as const,
      humanGate: "GATE",
    },
    labels: {
      dimensionsHeading: "DIM-H",
      itemsHeading: "ITEMS-H",
      responseCountLabel: "RESP-L",
      dataPolicy: "POLICY-L",
      results: "RESULTS-L",
    },
    disclaimer: "SCREEN-DISC",
  };

  it("renders a scientist scale read-only with no business disclaimer", () => {
    const { container } = render(<ScaleDetail scale={scale} {...base} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Scale Name");
    expect(container.textContent).toContain("SCREEN-DISC");
    expect(container.textContent).toContain("Item one");
    expect(container.textContent).toContain("Item two");
    expect(container.textContent).toContain("HIGH");
    for (const text of ["DIM-H", "ITEMS-H", "RESP-L", "POLICY-L", "RESULTS-L"]) {
      expect(container.textContent).toContain(text);
    }
    expect(container.querySelector('[data-slot="validity-ladder-full"]')).not.toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("form, input, a")).toBeNull();
  });

  it("renders the business disclaimer for a business scale", () => {
    render(
      <ScaleDetail
        scale={{ ...scale, creatorRole: "business" }}
        {...base}
        businessDisclaimer="BIZ-DISC"
      />,
    );
    expect(screen.getByText("BIZ-DISC")).toBeTruthy();
  });

  it("throws for a business scale without businessDisclaimer", () => {
    vi.spyOn(console, "error").mockImplementation(() => { });
    expect(() => render(<ScaleDetail scale={{ ...scale, creatorRole: "business" }} {...base} />)).toThrow(
      /businessDisclaimer/,
    );
    vi.restoreAllMocks();
  });
});
