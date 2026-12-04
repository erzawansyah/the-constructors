// @vitest-environment jsdom
// Report page restyle ("Committee in Color"): header layout, evidence cards and member chips.
// All texts and data are TEST ONLY.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TEST_ONLY_RUN_REPORT } from "@/agents/reporter/__tests__/fixtures";
import type { RunReport } from "@/agents/reporter/schemas";

import { ReportFramework } from "../ReportFramework";
import { ReportHeader } from "../ReportHeader";
import { ReportLog } from "../ReportLog";
import { ReportModels } from "../ReportModels";
import { ReportPanel } from "../ReportPanel";
import { ReportStructural } from "../ReportStructural";

afterEach(() => cleanup());
const report = (): RunReport => structuredClone(TEST_ONLY_RUN_REPORT);
const NC = "T-NOT-COMPUTED";

function renderHeader(reviewLink: { href: string; label: string } | null) {
  return render(
    <ReportHeader
      heading="T-HEADING"
      scaleName="T-SCALE"
      tier={3}
      badgeTemplate="T-RUNG {rung} {label}"
      rungLabels={["T-R0", "T-R1", "T-R2", "T-R3", "T-R4", "T-R5"]}
      humanGate="T-GATE"
      maxRungNote="T-MAX"
      ladderHeading="T-LADDER"
      screeningDisclaimer="T-SCREEN"
      businessDisclaimer="T-BUSINESS"
      tierNote="T-NOTE"
      backToRun={{ href: "/runs/x", label: "T-BACK" }}
      reviewLink={reviewLink}
      exportLink={{ href: "/runs/x/report/export", label: "T-EXPORT" }}
      printLabel="T-PRINT"
    />,
  );
}

describe("ReportHeader layout", () => {
  it("puts the back link first, the heading as an eyebrow and the scale name as the only h1", () => {
    const { container } = renderHeader(null);
    const back = screen.getByRole("link", { name: "T-BACK" });
    expect(back.getAttribute("data-print")).toBe("hide");
    expect(back.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    const eyebrow = container.querySelector('[data-slot="report-eyebrow"]') as HTMLElement;
    expect(eyebrow.textContent).toBe("T-HEADING");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("T-SCALE");
    expect(back.compareDocumentPosition(eyebrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Decorative pips beside the badge text.
    expect(container.querySelector('[data-slot="ladder-gauge"]')?.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows both disclaimers in one box and the ladder in its own named card", () => {
    const { container } = renderHeader(null);
    const box = container.querySelector('[data-slot="disclaimer-box"]') as HTMLElement;
    expect(within(box).getByText("T-SCREEN")).toBeTruthy();
    expect(within(box).getByText("T-BUSINESS")).toBeTruthy();
    const card = screen.getByRole("region", { name: "T-LADDER" });
    expect(card.getAttribute("data-slot")).toBe("report-ladder-card");
    expect(card.querySelector('[data-slot="validity-ladder-full"]')).not.toBeNull();
  });

  it("orders the actions: the scale page link first, then print and export, all hidden in print", () => {
    renderHeader({ href: "/dashboard/scales/s", label: "T-SCALE-PAGE" });
    const nav = screen.getByRole("link", { name: "T-SCALE-PAGE" }).closest("nav") as HTMLElement;
    expect(nav.getAttribute("data-print")).toBe("hide");
    const order = [
      within(nav).getByRole("link", { name: "T-SCALE-PAGE" }),
      within(nav).getByRole("button", { name: "T-PRINT" }),
      within(nav).getByRole("link", { name: "T-EXPORT" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

const panelLabels = {
  section: "T-PANEL",
  screeningLabel: "T-LLM-LABEL",
  statement: "T-LLM-STATEMENT",
  notComputed: NC,
  table: { judge: "T-judge", vendor: "T-vendor", model: "T-model", item: "T-item", n: "T-n", a: "T-a", uncertain: "T-unc", i_cvi: "T-icvi", kappa_star: "T-k", verdict: "T-verdict", method: "T-method", threshold: "T-thr" },
};

describe("Evidence cards", () => {
  it("Panel: the member portrait, the screening label, the member name, the statement and the judge and item counts", () => {
    const r = report();
    const { container } = render(
      <ReportPanel panel={r.panel} decimals={2} memberName="T-PANEL-MEMBER" labels={panelLabels} />,
    );
    const card = container.querySelector('[data-slot="evidence-card"]') as HTMLElement;
    expect(card.getAttribute("data-stage")).toBe("content_panel");
    expect(card.querySelector('[data-slot="member-portrait"]')?.getAttribute("aria-hidden")).toBe("true");
    expect(within(card).getByRole("heading", { level: 3 }).textContent).toBe("T-LLM-LABEL");
    expect(within(card).getByText("T-PANEL-MEMBER")).toBeTruthy();
    expect(within(card).getByText("T-LLM-STATEMENT")).toBeTruthy();
    const facts = card.querySelector('[data-slot="evidence-facts"]') as HTMLElement;
    const judges = within(facts).getByText("T-judge").nextElementSibling as HTMLElement;
    expect(judges.textContent).toBe(String(r.panel!.judges.length));
    expect(judges.querySelector('[data-slot="mono-number"]')).not.toBeNull();
    // The detailed tables stay below the card.
    expect(container.querySelectorAll("table").length).toBe(3);
  });

  it("Structural: removal counts per method in the card, the tables unchanged", () => {
    const r = report();
    const { container } = render(
      <ReportStructural
        structural={r.structural}
        decimals={2}
        memberName="T-ANALYST"
        labels={{ section: "T-S", screeningLabel: "T-SL", statement: "T-ST", notComputed: NC, table: { item: "T-i", method: "T-m", score: "T-s", provider: "T-p", model: "T-mo" } }}
      />,
    );
    const card = container.querySelector('[data-slot="evidence-card"]') as HTMLElement;
    expect(card.getAttribute("data-stage")).toBe("structural_screening");
    const facts = card.querySelector('[data-slot="evidence-facts"]') as HTMLElement;
    expect((within(facts).getByText("uva").nextElementSibling as HTMLElement).textContent).toBe(
      String(r.structural!.removed.uva.length),
    );
    expect(container.querySelectorAll("table").length).toBe(3);
  });

  it("Framework: the Librarian's card titled with the member name, the section heading kept once", () => {
    const r = report();
    const { container } = render(
      <ReportFramework
        framework={r.framework}
        works={r.works}
        theoryChoices={[]}
        memberName="T-LIBRARIAN"
        labels={{ sectionFramework: "T-FRAMEWORK", sectionTheory: "T-THEORY", followedBrief: "T-F", frameworkRevisedNote: "T-R", emptySearchNote: "T-E" }}
      />,
    );
    const card = container.querySelector('[data-slot="evidence-card"]') as HTMLElement;
    expect(card.getAttribute("data-stage")).toBe("literature");
    expect(within(card).getByRole("heading", { level: 3 }).textContent).toBe("T-LIBRARIAN");
    expect(screen.getAllByText("T-FRAMEWORK")).toHaveLength(1);
  });
});

describe("Member chips in the log and models tables", () => {
  const logLabels = { sectionDecisions: "T-D", sectionQuestions: "T-Q", table: { stage: "T-s", decision: "T-d", rationale: "T-r", time: "T-t", question: "T-q", answer: "T-a", type: "T-ty" } };
  const modelLabels = { sectionModels: "T-M", sectionConfig: "T-C", table: { stage: "T-s", judge: "T-j", prompt: "T-p", prompt_version: "T-pv", vendor: "T-v", model: "T-m", temperature: "T-te", calls: "T-ca", file: "T-f", hash: "T-h", method: "T-me", score: "T-sc" } };

  it("shows a tinted chip with the member name and keeps the raw stage code in data-stage", () => {
    const r = report();
    const stages = new Set([...r.decisions.map((d) => d.stage), ...r.models.map((m) => m.stage)]);
    const names = Object.fromEntries([...stages].map((s) => [s, `T-NAME-${s}`]));
    const { container } = render(
      <>
        <ReportLog decisions={r.decisions} questions={r.questions} memberNames={names} labels={logLabels} />
        <ReportModels models={r.models} config={r.config} memberNames={names} labels={modelLabels} />
      </>,
    );
    const chips = [...container.querySelectorAll('[data-slot="stage-chip"]')];
    const committeeRows = [...r.decisions, ...r.questions, ...r.models].filter((row) =>
      ["interviewer", "literature", "item_writer", "language_reviewer", "content_panel", "structural_screening", "simulation", "reporter"].includes(row.stage) && names[row.stage] !== undefined,
    );
    expect(chips.length).toBeGreaterThan(0);
    expect(chips).toHaveLength(committeeRows.length);
    for (const chip of chips) {
      const stage = chip.getAttribute("data-stage") as string;
      expect(chip.textContent).toBe(`T-NAME-${stage}`);
      expect(chip.className).toContain("member-tint");
    }
  });

  it("keeps the raw stage code when no member names are given", () => {
    const r = report();
    const { container } = render(<ReportLog decisions={r.decisions} questions={r.questions} labels={logLabels} />);
    expect(container.querySelector('[data-slot="stage-chip"]')).toBeNull();
    if (r.decisions.length > 0) expect(screen.getAllByText(r.decisions[0].stage).length).toBeGreaterThan(0);
  });
});

describe("Table columns do not collapse (production regression)", () => {
  it("a member chip never wraps its name and hides the portrait's prop icon", () => {
    const r = report();
    const stage = r.dropped[0].stage;
    const { container } = render(
      <ReportLog
        decisions={r.decisions}
        questions={r.questions}
        memberNames={{ [stage]: "T-LONG MEMBER NAME", content_panel: "T-PANEL" }}
        labels={{ sectionDecisions: "T-D", sectionQuestions: "T-Q", table: { stage: "T-s", decision: "T-d", rationale: "T-r", time: "T-t", question: "T-q", answer: "T-a", type: "T-ty" } }}
      />,
    );
    const chip = container.querySelector('[data-slot="stage-chip"]') as HTMLElement;
    expect(chip.className).toContain("whitespace-nowrap");
    expect(chip.className).toContain("shrink-0");
    expect(chip.innerHTML).not.toContain("overflow-wrap:anywhere");
    expect(chip.querySelector('[data-slot="portrait-prop"]')).toBeNull();
  });

  it("running-text columns keep a minimum width; other columns do not", () => {
    const r = report();
    const { container } = render(
      <ReportLog
        decisions={r.decisions}
        questions={r.questions}
        labels={{ sectionDecisions: "T-D", sectionQuestions: "T-Q", table: { stage: "T-s", decision: "T-d", rationale: "T-r", time: "T-t", question: "T-q", answer: "T-a", type: "T-ty" } }}
      />,
    );
    const firstRow = container.querySelector("tbody tr") as HTMLElement;
    const cells = [...firstRow.querySelectorAll("td")];
    expect(cells.map((td) => td.getAttribute("data-text-column"))).toEqual([null, "true", "true", null]);
    expect(cells[1].className).toContain("min-w-[16rem]");
    expect(cells[0].className).not.toContain("min-w-[16rem]");
  });
});
