// @vitest-environment jsdom
// report-and-review task 9.3. FR-REP-30 to FR-REP-33, FR-REP-40, FR-REP-48. All texts and data are TEST ONLY.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TEST_ONLY_RUN_REPORT } from "@/agents/reporter/__tests__/fixtures";
import type { RunReport } from "@/agents/reporter/schemas";

import { ReportDropped } from "../ReportDropped";
import { ReportPanel } from "../ReportPanel";
import { ReportStructural } from "../ReportStructural";

afterEach(() => cleanup());
const report = (): RunReport => structuredClone(TEST_ONLY_RUN_REPORT);

const NC = "T-NOT-COMPUTED";

describe("ReportDropped", () => {
  const labels = {
    section: "T-DROPPED",
    none: "T-NONE",
    notComputed: NC,
    table: { item: "T-item", text: "T-text", stage: "T-stage", reason: "T-reason", metrics: "T-metrics", threshold: "T-threshold", config_hash: "T-hash" },
  };

  it("shows one row per dropped item with all fields", () => {
    const r = report();
    render(<ReportDropped dropped={r.dropped} decimals={2} labels={labels} />);
    expect(screen.getAllByRole("row")).toHaveLength(r.dropped.length + 1);
    expect(screen.getByText("it-5@v1")).toBeTruthy();
    expect(screen.getByText("uva_redundant")).toBeTruthy();
    expect(screen.getByText("0.25")).toBeTruthy();
  });

  it("shows the stage as a chip with a decorative portrait and the member name when the name is known", () => {
    const r = report();
    const stage = r.dropped[0].stage;
    const { container } = render(
      <ReportDropped dropped={r.dropped} decimals={2} labels={labels} memberNames={{ [stage]: "T-MEMBER" }} />,
    );
    const chip = container.querySelector('[data-slot="stage-chip"]');
    expect(chip?.textContent).toBe("T-MEMBER");
    expect(chip?.querySelector('[data-slot="member-portrait"]')?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps the raw stage code when no member name is given", () => {
    const r = report();
    const { container } = render(<ReportDropped dropped={r.dropped} decimals={2} labels={labels} />);
    expect(container.querySelector('[data-slot="stage-chip"]')).toBeNull();
    expect(screen.getAllByText(r.dropped[0].stage).length).toBeGreaterThan(0);
  });

  it("shows the none text for no dropped items and not-computed for a null threshold", () => {
    const r = report();
    render(<ReportDropped dropped={[]} decimals={2} labels={labels} />);
    expect(screen.getByText("T-NONE")).toBeTruthy();
    cleanup();
    r.dropped[0].thresholdValue = null;
    render(<ReportDropped dropped={r.dropped} decimals={2} labels={labels} />);
    expect(screen.getAllByText(NC).length).toBeGreaterThan(0);
  });
});

describe("ReportPanel", () => {
  const labels = {
    section: "T-PANEL",
    screeningLabel: "T-LLM-LABEL",
    statement: "T-LLM-STATEMENT",
    notComputed: NC,
    table: { judge: "T-judge", vendor: "T-vendor", model: "T-model", item: "T-item", n: "T-n", a: "T-a", uncertain: "T-unc", i_cvi: "T-icvi", kappa_star: "T-k", verdict: "T-verdict", method: "T-method", threshold: "T-thr" },
  };

  it("renders the label and statement next to the section and shows c and d as not computed, never 0", () => {
    const r = report();
    const { container } = render(<ReportPanel panel={r.panel} decimals={2} labels={labels} />);
    expect(screen.getByText("T-LLM-LABEL")).toBeTruthy();
    expect(screen.getByText("T-LLM-STATEMENT")).toBeTruthy();
    // two not-computed cells (c and d) per item
    expect(screen.getAllByText(NC)).toHaveLength(r.panel!.items.length * 2);
    expect(container.textContent).not.toMatch(/\b0\.00\b/);
  });

  it("a null panel shows the not-computed text", () => {
    render(<ReportPanel panel={null} decimals={2} labels={labels} />);
    expect(screen.getByText(NC)).toBeTruthy();
  });
});

describe("ReportStructural", () => {
  const labels = {
    section: "T-STRUCT",
    screeningLabel: "T-STRUCT-LABEL",
    statement: "T-STRUCT-STATEMENT",
    notComputed: NC,
    table: { item: "T-item", method: "T-method", score: "T-score", provider: "T-provider", model: "T-model" },
  };

  it("renders the label, statement, removals and both NMI values", () => {
    const r = report();
    const { container } = render(<ReportStructural structural={r.structural} decimals={2} labels={labels} />);
    expect(screen.getByText("T-STRUCT-LABEL")).toBeTruthy();
    expect(screen.getByText("T-STRUCT-STATEMENT")).toBeTruthy();
    expect(screen.getByText("it-5")).toBeTruthy();
    expect(screen.getByText("0.50")).toBeTruthy();
    expect(screen.getByText("0.75")).toBeTruthy();
    expect(container.querySelectorAll('[data-slot="mono-number"]').length).toBeGreaterThan(3);
  });

  it("a null nmi.initial shows not computed and never 0", () => {
    const r = report();
    r.structural!.nmi.initial = null;
    render(<ReportStructural structural={r.structural} decimals={2} labels={labels} />);
    expect(screen.getAllByText(NC)).toHaveLength(1);
    expect(screen.queryByText("0.00")).toBeNull();
  });
});
