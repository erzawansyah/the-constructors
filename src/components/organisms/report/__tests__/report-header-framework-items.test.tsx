// @vitest-environment jsdom
// report-and-review task 9.2. FR-REP-25 to FR-REP-29, FR-REP-39, FR-REP-47 to FR-REP-50, FR-REP-54.
// All texts and data are TEST ONLY.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TEST_ONLY_RUN_REPORT } from "@/agents/reporter/__tests__/fixtures";
import type { RunReport } from "@/agents/reporter/schemas";

import { ReportExistingScales } from "../ReportExistingScales";
import { ReportFramework } from "../ReportFramework";
import { ReportHeader, type ReportHeaderProps } from "../ReportHeader";
import { ReportItems } from "../ReportItems";

afterEach(() => cleanup());

const report = (): RunReport => structuredClone(TEST_ONLY_RUN_REPORT);

function header(over: Partial<ReportHeaderProps> = {}) {
  return render(
    <ReportHeader
      heading="T-HEADING"
      scaleName="T-SCALE <b>x</b>"
      tier={2}
      badgeTemplate="T-RUNG {rung} {label}"
      rungLabels={["T-R0", "T-R1", "T-R2", "T-R3", "T-R4", "T-R5"]}
      humanGate="T-GATE"
      maxRungNote="T-MAX"
      ladderHeading="T-LADDER"
      screeningDisclaimer="T-SCREEN"
      businessDisclaimer={null}
      tierNote="T-NOTE"
      backToRun={{ href: "/runs/x", label: "T-BACK" }}
      reviewLink={null}
      exportLink={{ href: "/runs/x/report/export", label: "T-EXPORT" }}
      printLabel="T-PRINT"
      {...over}
    />,
  );
}

describe("ReportHeader", () => {
  it("a Scientist sees the first disclaimer only; a Business user sees both", () => {
    header();
    expect(screen.getAllByText("T-SCREEN").length).toBeGreaterThan(0);
    expect(screen.queryByText("T-BUSINESS")).toBeNull();
    cleanup();
    header({ businessDisclaimer: "T-BUSINESS" });
    expect(screen.getAllByText("T-SCREEN").length).toBeGreaterThan(0);
    expect(screen.getByText("T-BUSINESS")).toBeTruthy();
  });

  it("marks the reached rung with aria-current and none for tier 0", () => {
    const { container } = header({ tier: 2 });
    const current = container.querySelectorAll('[aria-current="step"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute("data-rung")).toBe("2");
    cleanup();
    const zero = header({ tier: 0 });
    expect(zero.container.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
  });

  it("shows the name as text and the tier note, export link and print button", () => {
    const { container } = header();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("T-NOTE")).toBeTruthy();
    expect(screen.getByRole("link", { name: "T-EXPORT" }).getAttribute("href")).toBe("/runs/x/report/export");
    expect(screen.getByRole("button", { name: "T-PRINT" })).toBeTruthy();
    expect(container.querySelector('nav[data-print="hide"]')).not.toBeNull();
  });

  it("renders every rung number inside a mono number", () => {
    const { container } = header();
    for (const rung of container.querySelectorAll('[data-slot="validity-rung"]')) {
      expect(rung.querySelector('[data-slot="mono-number"]')).not.toBeNull();
    }
  });
});

const FRAMEWORK_LABELS = {
  sectionFramework: "T-FRAMEWORK",
  sectionTheory: "T-THEORY",
  followedBrief: "T-FOLLOWED",
  frameworkRevisedNote: "T-REVISED",
  emptySearchNote: "T-EMPTY",
};

describe("ReportFramework", () => {
  it("renders a report without the optional fields", () => {
    const r = report();
    render(<ReportFramework framework={r.framework} works={r.works} theoryChoices={r.theoryChoices} labels={FRAMEWORK_LABELS} />);
    expect(screen.getByText("T-FRAMEWORK")).toBeTruthy();
    expect(screen.queryByText("T-REVISED")).toBeNull();
    expect(screen.queryByText("T-THEORY")).toBeNull();
  });

  it("renders every optional field when present", () => {
    const r = report();
    r.framework.revisedAfterTheory = true;
    const alt = { text: "TEST ONLY <i>alt</i>", citations: ["w-1"], modelKnowledge: false, emptySearchBasis: ["t-1"] };
    r.theoryChoices = [
      {
        id: "c1",
        point: "T-POINT",
        alternatives: [alt, { ...alt, text: "TEST ONLY other" }],
        briefField: "time_frame",
        briefAlternativeIndex: 0,
        resolution: {
          by: "committee",
          alternativeIndex: 0,
          decisionId: "44444444-4444-4444-8444-444444444444",
          followedBrief: true,
          rationale: "T-RATIONALE <u>x</u>",
        },
      },
    ];
    const { container } = render(
      <ReportFramework framework={r.framework} works={r.works} theoryChoices={r.theoryChoices} labels={FRAMEWORK_LABELS} />,
    );
    expect(screen.getByText("T-REVISED")).toBeTruthy();
    expect(screen.getByText("T-THEORY")).toBeTruthy();
    expect(screen.getByText("T-FOLLOWED")).toBeTruthy();
    expect(screen.getByText("T-RATIONALE <u>x</u>")).toBeTruthy();
    expect(container.querySelector("i, u")).toBeNull();
    expect(container.textContent).toContain("TEST ONLY work");
    expect(screen.getAllByText("T-EMPTY").length).toBeGreaterThan(0);
  });
});

const SCALE_LABELS = {
  section: "T-SCALES",
  none: "T-NONE",
  noteLabel: "T-NOTE-LABEL",
  doiVerified: "T-VERIFIED",
  doiUnverified: "T-UNVERIFIED",
  doiMissing: "T-NODOI",
  licenseUnknown: "T-LICENSE",
};

describe("ReportExistingScales", () => {
  it("shows the none text for an empty list", () => {
    const r = report();
    render(<ReportExistingScales existingScales={r.existingScales} works={r.works} labels={SCALE_LABELS} />);
    expect(screen.getByText("T-NONE")).toBeTruthy();
  });

  it("shows the note under its label only when present", () => {
    const r = report();
    const base = {
      id: "s1", name: "T-NAME", constructMeasured: "T-C", workKey: "w-1", doi: "10.0000/test-only",
      doiStatus: "verified" as const, crossrefTitle: null, licenseStatus: "unknown" as const,
      catalogScaleId: null, match: "true" as const,
    };
    render(
      <ReportExistingScales
        existingScales={{ ...r.existingScales, found: [{ ...base, note: "T-ASSESSMENT" }, { ...base, id: "s2", name: "T-NAME2", doi: null }] }}
        works={r.works}
        labels={SCALE_LABELS}
      />,
    );
    expect(screen.getAllByText("T-NOTE-LABEL")).toHaveLength(1);
    expect(screen.getByText(/T-ASSESSMENT/)).toBeTruthy();
    expect(screen.getByText(/T-NODOI/)).toBeTruthy();
  });
});

describe("ReportItems", () => {
  const labels = {
    sectionItems: "T-ITEMS",
    sectionReserve: "T-RESERVE",
    aiWritten: "T-AI",
    edited: "T-EDITED",
    added: "T-ADDED",
    table: {
      item: "T-c-item", text: "T-c-text", dimension: "T-c-dim", indicator: "T-c-ind", feature: "T-c-feat",
      context: "T-c-ctx", origin: "T-c-origin", versions: "T-c-ver", label: "T-c-label",
    },
  };

  it("shows an AI chip on every item and edited or added chips on the marked ones", () => {
    const r = report();
    r.items[0].text = "TEST ONLY <b>bold</b>";
    const { container } = render(
      <ReportItems items={r.items} reserve={r.reserve} editedItemIds={["it-1"]} addedItemIds={["it-2"]} labels={labels} />,
    );
    expect(screen.getAllByText("T-AI")).toHaveLength(r.items.length);
    expect(screen.getAllByText("T-EDITED")).toHaveLength(1);
    expect(screen.getAllByText("T-ADDED")).toHaveLength(1);
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("TEST ONLY <b>bold</b>")).toBeTruthy();
    expect(screen.getByText("T-RESERVE")).toBeTruthy();
  });

  it("puts every version count inside a mono number", () => {
    const r = report();
    const { container } = render(
      <ReportItems items={r.items} reserve={[]} editedItemIds={[]} addedItemIds={[]} labels={labels} />,
    );
    expect(container.querySelectorAll('table [data-slot="mono-number"]').length).toBe(r.items.length);
    // Above the table: one coloured bar per dimension, its item count also in a mono number.
    const dimensionNames = new Set(r.items.map((item) => item.dimensionName));
    const bars = container.querySelector('[data-slot="dimension-bars"]') as HTMLElement;
    expect(bars.querySelectorAll("li")).toHaveLength(dimensionNames.size);
    expect(bars.querySelectorAll('[data-slot="mono-number"]')).toHaveLength(dimensionNames.size);
    expect(screen.queryByText("T-RESERVE")).toBeNull();
  });
});
