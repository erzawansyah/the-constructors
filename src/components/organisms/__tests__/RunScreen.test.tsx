// @vitest-environment jsdom
// Task 10.9. Requirements 5.7, 5.10, 5.11, 6.2, 6.3, 6.7, 6.8, 6.9, 7.9, 7.11, 8.2, 8.8, 10.1, 10.5, 15.3, 15.8.
// All texts, ids and the poll interval are TEST ONLY.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import { STAGE_ORDER } from "@/pipeline/registry";
import { RunScreen, type RunScreenProps } from "../RunScreen";
import type { CommitteeLabels } from "@/lib/run-screen/committee-labels";
import {
  ATTEMPT_STATUS_VALUES,
  RUN_STATUSES,
  type RunScreenLabels,
  type RunScreenView,
} from "@/lib/run-screen/view";

const POLL_SECONDS = 5; // TEST ONLY poll interval
const POLL_MS = POLL_SECONDS * 1000;

const STAGE_NAMES = STAGE_ORDER;

function labels(): RunScreenLabels {
  const runStatus = Object.fromEntries(
    RUN_STATUSES.map((s) => [s, `TEST ONLY run ${s}`]),
  );
  const attemptStatus = Object.fromEntries(
    ATTEMPT_STATUS_VALUES.map((s) => [s, `TEST ONLY attempt ${s}`]),
  );
  const stageNames = Object.fromEntries(
    STAGE_NAMES.map((s) => [s, `TEST ONLY stage ${s}`]),
  );
  return {
    runStatus,
    attemptStatus,
    answeredLabel: "TEST ONLY answered",
    stageNames,
    heading: "TEST ONLY heading",
    stagesHeading: "TEST ONLY stages",
    currentStepLabel: "TEST ONLY current",
    questionHeading: "TEST ONLY question heading",
    answerOptionsLabel: "TEST ONLY options",
    answerTextLabel: "TEST ONLY answer text",
    answerSubmit: "TEST ONLY submit",
    answerEmpty: "TEST ONLY empty",
    answerSent: "TEST ONLY sent",
    cancelButton: "TEST ONLY cancel",
    cancelPrompt: "TEST ONLY sure?",
    cancelYes: "TEST ONLY yes",
    cancelNo: "TEST ONLY no",
    pollError: "TEST ONLY poll error",
    notFound: "TEST ONLY not found",
    backToDashboard: "TEST ONLY back",
    stubNotice: "TEST ONLY stub notice",
    partialStubNotice: "TEST ONLY partial stub notice",
    preparingNextQuestion: "TEST ONLY preparing",
  } as unknown as RunScreenLabels;
}

function committee(): CommitteeLabels {
  return {
    memberNames: Object.fromEntries(
      STAGE_NAMES.map((s) => [s, `TEST ONLY member ${s}`]),
    ) as CommitteeLabels["memberNames"],
    cancelledStageTemplate: "TEST ONLY stopped at {stage}",
    minutesHeading: "TEST ONLY minutes",
    stepProgressTemplate: "TEST ONLY step {n} of {total}",
    stepsNotStartedTemplate: "TEST ONLY {n} more steps",
  };
}

function view(over: Partial<RunScreenView> = {}): RunScreenView {
  return {
    status: "running",
    currentStage: "interviewer",
    stubCoverage: "none",
    preparingNextQuestion: false,
    brief: null,
    stages: [{ name: "interviewer", status: "running" }],
    openQuestion: null,
    terminal: null,
    ...over,
  };
}

const QUESTION = {
  id: "TEST ONLY interrupt",
  stage: "interviewer" as const,
  question: "TEST ONLY question?",
  options: null,
};

function setup(over: Partial<RunScreenProps> & { initialView?: RunScreenView } = {}) {
  const props: RunScreenProps = {
    runId: "TEST ONLY run",
    requestText: "TEST ONLY request",
    initialView: view(),
    labels: labels(),
    committee: committee(),
    pollIntervalSeconds: POLL_SECONDS,
    maxAnswerChars: 50, // TEST ONLY
    answerAction: vi.fn(async () => ({ status: "answered" as const })),
    cancelAction: vi.fn(),
    ...over,
  };
  return { props, ...render(<RunScreen {...props} />) };
}

function respond(fetchMock: ReturnType<typeof vi.fn>, body: unknown, ok = true) {
  fetchMock.mockResolvedValueOnce({ ok, json: async () => body });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function tick() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(POLL_MS);
  });
}

describe("RunScreen", () => {
  it("renders Request_Text literally with wrapping classes", () => {
    setup({ requestText: "<b>TEST ONLY</b>" });
    const p = screen.getByText("<b>TEST ONLY</b>");
    expect(p.querySelector("b")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
    expect(p.className).toContain("min-w-0");
    expect(p.className).toContain("[overflow-wrap:anywhere]");
  });

  it("labels an answered stage row from labels.answeredLabel with the neutral tone", () => {
    const { container } = setup({
      initialView: view({
        status: "running",
        currentStage: null,
        stages: [{ name: "interviewer", status: "answered" }],
      }),
    });
    // The Minutes list repeats the status text, so it shows more than once (visual-committee 12.4).
    expect(screen.getAllByText("TEST ONLY answered").length).toBeGreaterThan(0);
    const chip = container.querySelector('[data-slot="committee-bench"] [data-slot="run-state-chip"]');
    expect(chip?.getAttribute("data-tone")).toBe("neutral");
  });

  it("shows the Stub_Notice for isStubRun and after a poll flips it", async () => {
    const first = setup({ initialView: view({ stubCoverage: "all" }) });
    expect(screen.getByText("TEST ONLY stub notice")).toBeTruthy();
    first.unmount();

    setup();
    expect(screen.queryByText("TEST ONLY stub notice")).toBeNull();
    respond(fetchMock, { kind: "view", view: view({ stubCoverage: "all" }) });
    await tick();
    expect(screen.getByText("TEST ONLY stub notice")).toBeTruthy();
  });

  it("uses the waiting tone on the status chip while awaiting_input", () => {
    setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
    });
    const chip = document.querySelector('[data-slot="run-state-chip"]');
    expect(chip?.textContent).toBe("TEST ONLY run awaiting_input");
    expect(chip?.getAttribute("data-tone")).toBe("waiting");
  });

  it("shows the answer form only when awaiting_input with an openQuestion", () => {
    setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
    });
    expect(screen.getByText("TEST ONLY question?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "TEST ONLY submit" })).toBeTruthy();
    cleanup();

    setup({ initialView: view({ status: "running", openQuestion: QUESTION }) });
    expect(screen.queryByRole("button", { name: "TEST ONLY submit" })).toBeNull();
    cleanup();

    setup({ initialView: view({ status: "awaiting_input", openQuestion: null }) });
    expect(screen.queryByRole("button", { name: "TEST ONLY submit" })).toBeNull();
  });

  it("keeps the view on a failed poll and hides the error after a later success", async () => {
    setup();
    fetchMock.mockRejectedValueOnce(new Error("TEST ONLY network"));
    await tick();
    expect(screen.getByText("TEST ONLY poll error")).toBeTruthy();
    expect(screen.getByText("TEST ONLY run running")).toBeTruthy();
    expect(screen.getByText("TEST ONLY request")).toBeTruthy();

    respond(fetchMock, { kind: "view", view: view() });
    await tick();
    expect(screen.queryByText("TEST ONLY poll error")).toBeNull();
  });

  it("shows RunNotFound on a not_found poll", async () => {
    setup();
    respond(fetchMock, { kind: "not_found" });
    await tick();
    expect(document.querySelector('[data-slot="run-not-found"]')).toBeTruthy();
    expect(screen.getByText("TEST ONLY not found")).toBeTruthy();
    expect(screen.queryByText("TEST ONLY heading")).toBeNull();
  });

  it("makes no fetch for a terminal initial status and shows no Cancel_Control", async () => {
    setup({
      initialView: view({
        status: "succeeded",
        currentStage: null,
        terminal: { kind: "succeeded", linkText: "TEST ONLY done", href: "/runs/x/report" },
      }),
    });
    await tick();
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "TEST ONLY cancel" })).toBeNull();
  });

  it("keeps polling after a cancelled result on a running run", async () => {
    const cancelAction = vi.fn(async () => ({
      status: "cancelled" as const,
      message: "TEST ONLY cancel requested",
    }));
    setup({ cancelAction });
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    });
    expect(cancelAction).toHaveBeenCalledWith("TEST ONLY run");
    expect(screen.getByText("TEST ONLY cancel requested")).toBeTruthy();

    respond(fetchMock, { kind: "view", view: view() });
    await tick();
    respond(fetchMock, { kind: "view", view: view() });
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  async function answerQuestion() {
    fireEvent.change(screen.getByLabelText("TEST ONLY answer text"), {
      target: { value: "TEST ONLY x" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "TEST ONLY submit" }));
    });
  }
  const asking = () => view({ status: "awaiting_input", openQuestion: QUESTION });

  it("keeps the sent text after a poll moves the run to running", async () => {
    setup({ initialView: asking() });
    await answerQuestion();
    expect(screen.getByText("TEST ONLY sent")).toBeTruthy();
    respond(fetchMock, { kind: "view", view: view() });
    await tick();
    expect(screen.getByText("TEST ONLY run running")).toBeTruthy();
    expect(screen.getByText("TEST ONLY sent")).toBeTruthy();
  });

  it("keeps the sent text on a poll with the same question id", async () => {
    setup({ initialView: asking() });
    await answerQuestion();
    respond(fetchMock, { kind: "view", view: asking() });
    await tick();
    expect(screen.getByText("TEST ONLY sent")).toBeTruthy();
  });

  it("clears the sent text on a poll with a different question id", async () => {
    setup({ initialView: asking() });
    await answerQuestion();
    respond(fetchMock, {
      kind: "view",
      view: view({
        status: "awaiting_input",
        openQuestion: { ...QUESTION, id: "TEST ONLY other" },
      }),
    });
    await tick();
    expect(screen.queryByText("TEST ONLY sent")).toBeNull();
  });

  it("clears the sent text on a terminal poll", async () => {
    setup({ initialView: asking() });
    await answerQuestion();
    respond(fetchMock, {
      kind: "view",
      view: view({
        status: "succeeded",
        currentStage: null,
        terminal: { kind: "succeeded", linkText: "TEST ONLY done", href: "/runs/x/report" },
      }),
    });
    await tick();
    expect(screen.queryByText("TEST ONLY sent")).toBeNull();
  });

  it("shows the cancel message while running and hides it after a terminal poll", async () => {
    const cancelAction = vi.fn(async () => ({
      status: "cancelled" as const,
      message: "TEST ONLY cancel requested",
    }));
    setup({ cancelAction });
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    });
    expect(screen.getByText("TEST ONLY cancel requested")).toBeTruthy();
    respond(fetchMock, {
      kind: "view",
      view: view({
        status: "cancelled",
        currentStage: null,
        terminal: { kind: "cancelled" },
      }),
    });
    await tick();
    expect(screen.queryByText("TEST ONLY cancel requested")).toBeNull();
  });

  it("shows the partial notice, not the stub notice, when only some attempts are stubs", () => {
    setup({ initialView: view({ stubCoverage: "some" }) });
    expect(screen.getByText("TEST ONLY partial stub notice")).toBeTruthy();
    expect(screen.queryByText("TEST ONLY stub notice")).toBeNull();
  });

  it("shows no stub notice when no attempt is a stub", () => {
    setup({ initialView: view({ stubCoverage: "none" }) });
    expect(screen.queryByText("TEST ONLY partial stub notice")).toBeNull();
    expect(screen.queryByText("TEST ONLY stub notice")).toBeNull();
  });

  it("shows Preparing the next question instead of the queued label", () => {
    setup({
      initialView: view({ status: "queued", preparingNextQuestion: true }),
    });
    const chip = document.querySelector('[data-slot="run-state-chip"]');
    expect(chip?.textContent).toBe("TEST ONLY preparing");
    cleanup();
    setup({ initialView: view({ status: "queued" }) });
    expect(
      document.querySelector('[data-slot="run-state-chip"]')?.textContent,
    ).toBe("TEST ONLY run queued");
  });

  it("shows the read-only brief when the view carries one", () => {
    setup({
      initialView: view({
        status: "running",
        brief: {
          heading: "TEST ONLY brief heading",
          constructLabel: "TEST ONLY construct label",
          constructName: "TEST ONLY construct name",
          entries: [
            { id: "construct_definition", label: "TEST ONLY l1", value: "TEST ONLY v1" },
            { id: "time_frame", label: "TEST ONLY l2", value: "TEST ONLY v2" },
          ],
          classificationLabel: "TEST ONLY class label",
          classificationValue: "TEST ONLY class value",
        },
      }),
    });
    for (const t of [
      "TEST ONLY brief heading",
      "TEST ONLY construct name",
      "TEST ONLY l1",
      "TEST ONLY v2",
      "TEST ONLY class value",
    ]) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    expect(document.querySelector('[data-slot="brief-panel"] input, [data-slot="brief-panel"] textarea, [data-slot="brief-panel"] button')).toBeNull();
  });

  it("hides the question form while the cancel request is in flight", async () => {
    let resolve!: (r: { status: "cancelled"; message: string }) => void;
    const cancelAction = vi.fn(
      () => new Promise<{ status: "cancelled"; message: string }>((r) => { resolve = r; }),
    );
    setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
      cancelAction,
    });
    expect(screen.getByRole("button", { name: "TEST ONLY submit" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    expect(screen.queryByRole("button", { name: "TEST ONLY submit" })).toBeNull();
    await act(async () => {
      resolve({ status: "cancelled", message: "TEST ONLY cancel requested" });
    });
    // The run is still awaiting_input until the worker acts; the form stays hidden.
    expect(screen.queryByRole("button", { name: "TEST ONLY submit" })).toBeNull();
    expect(screen.queryByText("TEST ONLY question?")).toBeNull();
  });

  it("brings the question form back when the cancel is refused", async () => {
    const cancelAction = vi.fn(async () => ({
      status: "refused" as const,
      message: "TEST ONLY refused",
    }));
    setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
      cancelAction,
    });
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    await act(async () => {});
    expect(screen.getByRole("button", { name: "TEST ONLY submit" })).toBeTruthy();
  });
});

describe("RunScreen committee bench and floor card (visual-committee)", () => {
  it("shows member names in the bench and not the old stage list", () => {
    const { container } = setup();
    expect(container.querySelector('[data-slot="committee-bench"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="stage-list"]')).toBeNull();
    expect(screen.getAllByText("TEST ONLY member interviewer").length).toBeGreaterThan(0);
  });

  it("puts the question in an asking floor card of the question's stage", () => {
    const { container } = setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
    });
    const card = container.querySelector('[data-slot="floor-card"]');
    expect(card?.getAttribute("data-state")).toBe("asking");
    expect(card?.getAttribute("data-stage") ?? card?.querySelector("[data-stage]")?.getAttribute("data-stage")).toBe("interviewer");
    expect(card?.textContent).toContain("TEST ONLY question?");
  });

  it("shows a working floor card while running with a current stage", () => {
    const { container } = setup();
    const card = container.querySelector('[data-slot="floor-card"]');
    expect(card?.getAttribute("data-state")).toBe("working");
  });

  it("uses the preparing label in the working card", () => {
    const { container } = setup({
      initialView: view({ preparingNextQuestion: true }),
    });
    const card = container.querySelector('[data-slot="floor-card"]');
    expect(card?.textContent).toContain("TEST ONLY preparing");
  });

  it.each(["succeeded", "failed", "cancelled"] as const)(
    "shows no floor card at %s",
    (status) => {
      const { container } = setup({ initialView: view({ status }) });
      expect(container.querySelector('[data-slot="floor-card"]')).toBeNull();
    },
  );

  it("shows no floor card and no question while a cancel is in flight", async () => {
    const cancelAction = vi.fn(() => new Promise<never>(() => {}));
    const { container } = setup({
      initialView: view({ status: "awaiting_input", openQuestion: QUESTION }),
      cancelAction,
    });
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    expect(container.querySelector('[data-slot="floor-card"]')).toBeNull();
    expect(screen.queryByText("TEST ONLY question?")).toBeNull();
  });
});

describe("RunScreen terminal outcome, Minutes and step progress (visual-committee Tier B)", () => {
  const cancelledView = () =>
    view({
      status: "cancelled",
      currentStage: null,
      stages: [
        { name: "interviewer", status: "succeeded" },
        { name: "literature", status: "cancelled" },
      ],
      terminal: { kind: "cancelled" },
    });

  it("at cancelled the header chip is absent and the terminal panel comes before the bench", () => {
    const { container } = setup({ initialView: cancelledView() });
    const panel = container.querySelector('[data-slot="terminal-panel"]');
    const bench = container.querySelector('[data-slot="committee-bench"]');
    expect(panel).not.toBeNull();
    expect(
      panel!.compareDocumentPosition(bench!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Only the stage chips remain; no chip sits outside the bench and the Minutes list.
    const outside = Array.from(container.querySelectorAll('[data-slot="run-state-chip"]')).filter(
      (c) => !c.closest('[data-slot="committee-bench"]') && !c.closest('[data-slot="minutes-list"]'),
    );
    expect(outside).toHaveLength(0);
  });

  it("shows the cancelled label once in the panel, the stage body, and keeps the slot's own Cancelled", () => {
    const { container } = setup({ initialView: cancelledView() });
    const panel = container.querySelector('[data-slot="terminal-panel"]')!;
    expect(panel.textContent).toContain("TEST ONLY run cancelled");
    expect(panel.textContent).toContain("TEST ONLY stopped at TEST ONLY stage literature");
    expect(screen.getAllByText("TEST ONLY attempt cancelled").length).toBeGreaterThan(0);
  });

  it("gives no stage body when no slot is cancelled", () => {
    const { container } = setup({
      initialView: view({ status: "cancelled", stages: [{ name: "interviewer", status: "succeeded" }], terminal: { kind: "cancelled" } }),
    });
    expect(container.querySelector('[data-slot="terminal-panel"]')?.querySelectorAll("p")).toHaveLength(1);
  });

  it("shows the Minutes with started members only", () => {
    const { container } = setup({
      initialView: view({
        stages: [
          { name: "interviewer", status: "succeeded" },
          { name: "literature", status: "running" },
          { name: "item_writer", status: "not_started" },
        ],
        currentStage: "literature",
      }),
    });
    const minutes = container.querySelector('[data-slot="minutes-list"]')!;
    expect(minutes.textContent).toContain("TEST ONLY minutes");
    expect(minutes.querySelectorAll("li")).toHaveLength(2);
  });

  it("shows the step progress in the floor card", () => {
    const { container } = setup({
      initialView: view({
        stages: [
          { name: "interviewer", status: "succeeded" },
          { name: "literature", status: "running" },
        ],
        currentStage: "literature",
      }),
    });
    expect(container.querySelector('[data-slot="floor-step-progress"]')?.textContent).toBe(
      "TEST ONLY step 2 of 2",
    );
  });

  it("shows every member in one bench row, with the progress text and no collapsed row", () => {
    const { container } = setup({
      initialView: view({
        stages: [
          { name: "interviewer", status: "succeeded" },
          { name: "literature", status: "running" },
          { name: "item_writer", status: "not_started" },
          { name: "language_reviewer", status: "not_started" },
        ],
        currentStage: "literature",
      }),
    });
    const bench = container.querySelector('[data-slot="committee-bench"]')!;
    const rows = [...bench.querySelectorAll("li")];
    expect(rows.map((r) => r.getAttribute("data-stage"))).toEqual([
      "interviewer",
      "literature",
      "item_writer",
      "language_reviewer",
    ]);
    expect(bench.querySelectorAll("ol")).toHaveLength(1);
    expect(bench.querySelectorAll("[data-collapsed]")).toHaveLength(0);
    expect(bench.querySelector('[data-slot="bench-more"]')).toBeNull();
    for (const li of rows) {
      const text = li.querySelector('[data-slot="bench-text"]')!;
      expect(text.className).toContain("sr-only");
      const stage = li.getAttribute("data-stage")!;
      expect(text.textContent).toContain(`TEST ONLY member ${stage}`);
      expect(text.textContent).toContain(`TEST ONLY stage ${stage}`);
    }
    expect(bench.querySelectorAll('li[aria-current="step"]')).toHaveLength(1);
    expect(bench.querySelector('li[aria-current="step"]')?.getAttribute("data-stage")).toBe("literature");
    expect(bench.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY step 2 of 4");
    // A live run keeps the floor card and the Minutes side by side.
    expect(container.querySelector('[data-slot="run-floor-layout"]')).not.toBeNull();
  });
});

describe("RunScreen finished run (one-row bench, full-width Minutes)", () => {
  const finishedView = () =>
    view({
      status: "succeeded",
      currentStage: null,
      stages: STAGE_ORDER.map((name) => ({ name, status: "succeeded" as const })),
      terminal: { kind: "succeeded", linkText: "TEST ONLY report", href: "/runs/x/report" },
    });

  it("shows the Reporter with its Done chip and step 8 of 8, with no current seat", () => {
    const { container } = setup({ initialView: finishedView() });
    const bench = container.querySelector('[data-slot="committee-bench"]')!;
    expect(bench.querySelectorAll("li")).toHaveLength(8);
    expect(bench.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
    const detail = bench.querySelector('[data-slot="bench-detail"]')!;
    expect(detail.getAttribute("data-stage")).toBe("reporter");
    expect(detail.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY step 8 of 8");
    expect(detail.textContent).toContain("TEST ONLY member reporter");
    const chip = detail.querySelector('[data-slot="run-state-chip"]')!;
    expect(chip.textContent).toContain("TEST ONLY attempt succeeded");
    expect(chip.getAttribute("data-tone")).toBe("kept");
  });

  it.each(["succeeded", "cancelled"] as const)(
    "lets the Minutes take the full content width when there is no floor card (%s)",
    (status) => {
      const base = finishedView();
      const { container } = setup({
        initialView:
          status === "succeeded"
            ? base
            : { ...base, status, terminal: { kind: "cancelled" } },
      });
      expect(container.querySelector('[data-slot="floor-card"]')).toBeNull();
      expect(container.querySelector('[data-slot="run-floor-layout"]')).toBeNull();
      const minutes = container.querySelector('[data-slot="minutes-list"]')!;
      // A direct child of the page column, not inside a two-column grid.
      expect(minutes.parentElement?.className).toContain("flex-col");
      expect(minutes.closest('[class*="grid-cols"]')).toBeNull();
    },
  );

  it("renders nothing absolutely positioned outside a positioned container in the bench", () => {
    const { container } = setup({ initialView: finishedView() });
    const bench = container.querySelector('[data-slot="committee-bench"]')!;
    for (const el of bench.querySelectorAll(".sr-only, [data-slot=bench-tip]")) {
      // Each visually hidden text and tooltip sits inside its seat, which is position: relative.
      expect(el.closest("li")?.className).toContain("relative");
    }
  });
});
