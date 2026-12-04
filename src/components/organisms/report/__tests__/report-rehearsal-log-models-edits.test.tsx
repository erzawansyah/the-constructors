// @vitest-environment jsdom
// report-and-review task 9.4. FR-REP-34 to FR-REP-37, FR-REP-40, FR-REP-49, FR-REP-10. All data is TEST ONLY.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TEST_ONLY_RUN_REPORT } from "@/agents/reporter/__tests__/fixtures";
import type { RunReport } from "@/agents/reporter/schemas";

import { ReportEditHistory } from "../ReportEditHistory";
import { ReportLog } from "../ReportLog";
import { ReportModels } from "../ReportModels";
import { ReportRehearsal } from "../ReportRehearsal";

afterEach(() => cleanup());
const report = (): RunReport => structuredClone(TEST_ONLY_RUN_REPORT);
const NC = "T-NOT-COMPUTED";

const RESULTS = {
  outcome: "success",
  cfa: {
    status: "success",
    fit_variant: "standard",
    fit_indices: { chisq: 1.5, df: 4, pvalue: null, cfi: 0.9, tli: 0.8, rmsea: 0.1, rmsea_ci_lower: 0.05, rmsea_ci_upper: 0.2, srmr: 0.07 },
    loadings: {},
    factor_correlations: {},
    warnings: [],
  },
  recovery: {
    items: [{ itemId: "it-1", dimensionId: "d1", loading: 0.4, positive: true }],
    pairs: [{ a: "d1", b: "d2", planted: 0.3, estimated: null, absDiff: null }],
    loadingsPositive: 1,
    itemCount: 1,
  },
  planted: { itemDimension: {}, correlation: 0.3, mean: 0, sd: 1, distribution: "normal", sampling_seed: 1 },
  personaCount: 10,
  modelId: "TEST ONLY model",
  itemIdMap: {},
};

const REH_LABELS = {
  section: "T-REH",
  skipped: "T-SKIPPED",
  simulationLabel: "T-SIM-LABEL",
  rungLabel: "T-RUNG-LABEL",
  notComputed: NC,
  table: { item: "T-item", dimension: "T-dim", loading: "T-load", planted: "T-pl", estimated: "T-est", difference: "T-diff", score: "T-score", type: "T-type" },
};

describe("ReportRehearsal", () => {
  it("shows the label text, the rung label and every fit value, a null staying not computed", () => {
    const r = report();
    r.rehearsal.results = RESULTS as never;
    const { container } = render(<ReportRehearsal rehearsal={r.rehearsal} decimals={2} labels={REH_LABELS} />);
    expect(screen.getByText("T-SIM-LABEL")).toBeTruthy();
    expect(screen.getByText("T-RUNG-LABEL")).toBeTruthy();
    expect(screen.getByText("TEST ONLY rehearsal label")).toBeTruthy();
    expect(screen.getByText("cfi")).toBeTruthy();
    expect(screen.getByText("0.90")).toBeTruthy();
    // pvalue, estimated and absDiff are null
    expect(screen.getAllByText(NC)).toHaveLength(3);
    expect(container.querySelectorAll('[data-slot="mono-number"]').length).toBeGreaterThan(5);
  });

  it("shows the skipped text and no fit value when skipped", () => {
    const r = report();
    r.rehearsal = { skipped: true, labelText: null, outcome: null, personaCount: null, converged: null, results: null };
    const { container } = render(<ReportRehearsal rehearsal={r.rehearsal} decimals={2} labels={REH_LABELS} />);
    expect(screen.getByText("T-SKIPPED")).toBeTruthy();
    expect(container.querySelectorAll("table")).toHaveLength(0);
  });
});

describe("no fit value outside the rehearsal section", () => {
  it("log, models and edit history show none", () => {
    const r = report();
    r.rehearsal.results = RESULTS as never;
    const { container } = render(
      <>
        <ReportLog
          decisions={r.decisions}
          questions={r.questions}
          labels={{ sectionDecisions: "T-D", sectionQuestions: "T-Q", table: { stage: "T-s", decision: "T-d", rationale: "T-r", time: "T-t", question: "T-q", answer: "T-a", type: "T-ty" } }}
        />
        <ReportModels
          models={r.models}
          config={r.config}
          labels={{ sectionModels: "T-M", sectionConfig: "T-C", table: { stage: "T-s", judge: "T-j", prompt: "T-p", prompt_version: "T-pv", vendor: "T-v", model: "T-m", temperature: "T-te", calls: "T-ca", file: "T-f", hash: "T-h", method: "T-me", score: "T-sc" } }}
        />
        <ReportEditHistory edits={[]} labels={{ section: "T-E", none: "T-NO-EDITS", table: { item: "i", type: "t", previous: "p", new: "n", time: "ti" } }} />
      </>,
    );
    for (const name of ["cfi", "tli", "rmsea", "srmr", "chisq"]) {
      expect(container.textContent).not.toContain(name);
    }
    expect(screen.getByText("T-NO-EDITS")).toBeTruthy();
    expect(screen.getByText("TEST ONLY decision")).toBeTruthy();
  });
});

describe("ReportEditHistory", () => {
  it("lists the rows when there are edits", () => {
    render(
      <ReportEditHistory
        edits={[{ item_id: "it-1", edit_type: "text_changed", previous_text: "T-OLD", new_text: "T-NEW <b>x</b>", created_at: "2026-01-01T00:00:00Z" }]}
        labels={{ section: "T-E", none: "T-NO-EDITS", table: { item: "i", type: "t", previous: "p", new: "n", time: "ti" } }}
      />,
    );
    expect(screen.getByText("T-NEW <b>x</b>")).toBeTruthy();
    expect(screen.queryByText("T-NO-EDITS")).toBeNull();
  });
});

describe("ReportModels", () => {
  it("shows the call count and the config hash", () => {
    const r = report();
    const { container } = render(
      <ReportModels
        models={r.models}
        config={r.config}
        labels={{ sectionModels: "T-M", sectionConfig: "T-C", table: { stage: "T-s", judge: "T-j", prompt: "T-p", prompt_version: "T-pv", vendor: "T-v", model: "T-m", temperature: "T-te", calls: "T-ca", file: "T-f", hash: "T-h", method: "T-me", score: "T-sc" } }}
      />,
    );
    expect(screen.getByText("4")).toBeTruthy();
    expect(container.textContent).toContain("TEST ONLY hash");
  });
});
