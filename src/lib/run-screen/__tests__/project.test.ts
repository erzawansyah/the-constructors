/**
 * run-screen examples for the Displayed_Stage_Status and the current step
 * (requirements 16.1 to 16.5, 16.14). All fixture values are TEST ONLY.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/copy/copy", () => ({
  copy: (key: string) => `TEST ONLY ${key}`,
}));

import type { RunView } from "@/pipeline/read-model";
import type { RunStatus } from "@/pipeline/state-machine";
import { projectRunView, type ProjectionDeps } from "../project";

const deps: ProjectionDeps = {
  text: (key) => `TEST ONLY ${key}`,
  failureText: (f) => `TEST ONLY failure ${f.code}`,
  logMissingFailure: () => {},
};

function viewWith(status: RunStatus, extra: Partial<RunView> = {}): RunView {
  return {
    status,
    currentStage: "interviewer",
    loopRound: 0,
    loopCounts: {},
    isStubRun: true,
    requestText: null,
    stages: [
      {
        name: "interviewer",
        nameKey: "stage_names.interviewer",
        status: "asked",
        attempt: 1,
        isStub: true,
      },
    ],
    ...extra,
  } as unknown as RunView;
}

const interviewStatus = (v: ReturnType<typeof projectRunView>) =>
  v.stages.find((s) => s.name === "interviewer")?.status;

describe("projectRunView displayed stage status examples", () => {
  it("shows cancelled and no current step for a run cancelled from awaiting_input, also when projected again", () => {
    const view = viewWith("cancelled");
    const first = projectRunView("TEST ONLY run", view, deps);
    expect(interviewStatus(first)).toBe("cancelled");
    expect(first.currentStage).toBeNull();
    const reloaded = projectRunView("TEST ONLY run", viewWith("cancelled"), deps);
    expect(reloaded).toEqual(first);
  });

  it.each(["queued", "running"] as const)(
    "shows answered right after an answer while the run is %s",
    (status) => {
      const out = projectRunView("TEST ONLY run", viewWith(status), deps);
      expect(interviewStatus(out)).toBe("answered");
      expect(out.currentStage).toBe("interviewer");
    },
  );

  it("shows asked while the run is awaiting_input", () => {
    const out = projectRunView("TEST ONLY run", viewWith("awaiting_input"), deps);
    expect(interviewStatus(out)).toBe("asked");
    expect(out.currentStage).toBe("interviewer");
  });

  it("shows answered and no current step for a failed run", () => {
    const out = projectRunView("TEST ONLY run", viewWith("failed"), deps);
    expect(interviewStatus(out)).toBe("answered");
    expect(out.currentStage).toBeNull();
  });
});

// In-app interviewer fixes 1, 4 and 5. All values are TEST ONLY.
describe("projectRunView interviewer follow-up", () => {
  const stage = (status: string) => [
    {
      name: "interviewer",
      nameKey: "stage_names.interviewer",
      status,
      attempt: 1,
      isStub: false,
    },
  ];

  it.each(["all", "some", "none"] as const)(
    "passes stubCoverage %s through",
    (stubCoverage) => {
      const out = projectRunView(
        "TEST ONLY run",
        viewWith("running", { stubCoverage } as Partial<RunView>),
        deps,
      );
      expect(out.stubCoverage).toBe(stubCoverage);
    },
  );

  it("prepares the next question only while queued after an interviewer answer", () => {
    const flag = (status: RunStatus, attempt: string) =>
      projectRunView(
        "TEST ONLY run",
        viewWith(status, { stages: stage(attempt) } as Partial<RunView>),
        deps,
      ).preparingNextQuestion;
    expect(flag("queued", "asked")).toBe(true);
    expect(flag("queued", "not_started")).toBe(false);
    expect(flag("queued", "succeeded")).toBe(false);
    expect(flag("running", "asked")).toBe(false);
    expect(flag("awaiting_input", "asked")).toBe(false);
  });

  it("projects the brief with five labelled entries and the classification", () => {
    const brief = {
      requestText: "TEST ONLY request",
      creatorRole: "scientist",
      constructName: "TEST ONLY construct",
      checklist: {
        construct_definition: "TEST ONLY d",
        target_population: "TEST ONLY p",
        intended_dimensions: "TEST ONLY i",
        time_frame: "TEST ONLY t",
        context_of_use: "TEST ONLY c",
      },
      clinical: {
        classification: "clinical",
        gateChoice: "proceed",
        constructSource: "request",
      },
      interviewTurns: 2,
    };
    const out = projectRunView(
      "TEST ONLY run",
      viewWith("succeeded", { brief } as Partial<RunView>),
      deps,
    );
    expect(out.brief).toEqual({
      heading: "TEST ONLY run_page.brief_heading",
      constructLabel: "TEST ONLY run_page.brief_construct_label",
      constructName: "TEST ONLY construct",
      entries: [
        ["construct_definition", "construct_definition", "TEST ONLY d"],
        ["target_population", "target_population", "TEST ONLY p"],
        ["intended_dimensions", "intended_dimensions", "TEST ONLY i"],
        ["time_frame", "time_frame", "TEST ONLY t"],
        ["context_of_use", "context_of_use", "TEST ONLY c"],
      ].map(([id, key, value]) => ({
        id,
        label: `TEST ONLY run_page.brief_${key}_label`,
        value,
      })),
      classificationLabel: "TEST ONLY run_page.brief_classification_label",
      classificationValue: "TEST ONLY run_page.brief_classification_clinical",
    });
  });

  it("has no brief when the view has none", () => {
    expect(
      projectRunView("TEST ONLY run", viewWith("running", { brief: null } as Partial<RunView>), deps).brief,
    ).toBeNull();
  });
});
