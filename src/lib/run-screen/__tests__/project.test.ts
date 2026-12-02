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
