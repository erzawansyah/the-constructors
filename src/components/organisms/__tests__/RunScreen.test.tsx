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
  } as unknown as RunScreenLabels;
}

function view(over: Partial<RunScreenView> = {}): RunScreenView {
  return {
    status: "running",
    currentStage: "interviewer",
    isStubRun: false,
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
    pollIntervalSeconds: POLL_SECONDS,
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
        stages: [{ name: "interviewer", status: "answered" }],
      }),
    });
    expect(screen.getByText("TEST ONLY answered")).toBeTruthy();
    const chip = container.querySelector('[data-slot="stage-list"] [data-slot="run-state-chip"]');
    expect(chip?.getAttribute("data-tone")).toBe("neutral");
  });

  it("shows the Stub_Notice for isStubRun and after a poll flips it", async () => {
    const first = setup({ initialView: view({ isStubRun: true }) });
    expect(screen.getByText("TEST ONLY stub notice")).toBeTruthy();
    first.unmount();

    setup();
    expect(screen.queryByText("TEST ONLY stub notice")).toBeNull();
    respond(fetchMock, { kind: "view", view: view({ isStubRun: true }) });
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
        terminal: { kind: "succeeded", body: "TEST ONLY done" },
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
        terminal: { kind: "succeeded", body: "TEST ONLY done" },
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
});
