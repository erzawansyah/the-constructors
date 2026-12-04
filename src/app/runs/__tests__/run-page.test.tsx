/**
 * Run_Page and its segment error view (run-screen task 11.2;
 * Requirements 4.2, 4.4, 4.6, 6.6, 10.2, 10.3, 15.3, 15.6).
 *
 * `server-only` is mocked to an empty module. `getRunView` and the server
 * actions are mocked. Config and copy come from a temporary `APP_CONFIG_DIR`
 * built from the committed copy and runtime files; every value written here is
 * TEST ONLY and nothing is written to `app-config/`.
 */
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";

vi.mock("server-only", () => ({}));
vi.mock("@/pipeline/read-model", () => ({ getRunView: vi.fn() }));
vi.mock("@/app/actions/pipeline-run", () => ({
  answerInterrupt: vi.fn(),
  cancelRun: vi.fn(),
}));
vi.mock("@/components/organisms/RunScreen", () => ({
  RunScreen: () => <div data-slot="run-screen-mock" />,
}));

import { clearConfigCache } from "@/lib/config";
import {
  readCommittedConfigText,
  useTempDirs,
} from "@/lib/config/__tests__/fixtures";
import { getRunView } from "@/pipeline/read-model";
import { withSiteChrome } from "@/components/templates/__tests__/site-chrome-fixture";

import RunError from "../[id]/error";
import RunPage from "../[id]/page";

const temp = useTempDirs();
const getRunViewMock = vi.mocked(getRunView);

type Tree = Record<string, Record<string, unknown>>;

const MEMBER_STAGES = [
  "interviewer",
  "literature",
  "item_writer",
  "language_reviewer",
  "content_panel",
  "structural_screening",
  "simulation",
  "reporter",
] as const;

function setConfig(opts: {
  pollSeconds: number | null;
  stubNotice: string | null;
  nullMemberStage?: (typeof MEMBER_STAGES)[number];
}): void {
  const copy = YAML.parse(readCommittedConfigText("copy")) as Tree;
  const members = (copy.committee as unknown as { members: Record<string, { name: string | null }> })
    .members;
  for (const stage of MEMBER_STAGES) {
    members[stage].name = stage === opts.nullMemberStage ? null : `TEST ONLY member ${stage}`; // TEST ONLY
  }
  copy.pipeline_run.stub_run_notice = opts.stubNotice; // TEST ONLY
  copy.run_page.not_found = "TEST ONLY run not found"; // TEST ONLY
  const runtime = YAML.parse(readCommittedConfigText("runtime")) as Tree;
  runtime.ui.poll_interval_seconds = opts.pollSeconds; // TEST ONLY
  vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ copy, runtime }));
  clearConfigCache();
}

async function renderPage(id: string) {
  const element = await RunPage({ params: Promise.resolve({ id }) });
  return renderToStaticMarkup(withSiteChrome(element));
}

beforeEach(() => {
  getRunViewMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Run_Page with a null read model", () => {
  it.each([
    ["an unknown id", "00000000-0000-4000-8000-000000000000"],
    ["a non-uuid id", "not-a-uuid"],
    ["a foreign run id", "11111111-1111-4111-8111-111111111111"],
  ])("renders the not-found text for %s", async (_label, id) => {
    setConfig({ pollSeconds: 3, stubNotice: "TEST ONLY stub notice" });
    getRunViewMock.mockResolvedValue(null);

    const html = await renderPage(id);

    expect(getRunViewMock).toHaveBeenCalledWith(id);
    expect(html).toContain("TEST ONLY run not found");
    expect(html).not.toContain("run-screen-mock");
  });

  it("rejects the render when getRunView throws", async () => {
    setConfig({ pollSeconds: 3, stubNotice: "TEST ONLY stub notice" });
    getRunViewMock.mockRejectedValue(new Error("TEST ONLY read failed"));

    await expect(renderPage("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
      "TEST ONLY read failed",
    );
  });
});

describe("Run_Page with unset config", () => {
  it("rejects naming a committee member name key when it is null", async () => {
    setConfig({
      pollSeconds: 3,
      stubNotice: "TEST ONLY stub notice",
      nullMemberStage: "literature",
    });
    getRunViewMock.mockResolvedValue(null);

    await expect(renderPage("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
      /committee\.members\.literature\.name/,
    );
    expect(getRunViewMock).not.toHaveBeenCalled();
  });

  it("rejects naming ui.poll_interval_seconds when it is null", async () => {
    setConfig({ pollSeconds: null, stubNotice: "TEST ONLY stub notice" });
    getRunViewMock.mockResolvedValue(null);

    await expect(renderPage("00000000-0000-4000-8000-000000000000")).rejects.toThrow(
      /ui\.poll_interval_seconds/,
    );
    expect(getRunViewMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown run id (null view)", "00000000-0000-4000-8000-000000000000"],
    ["another run id", "22222222-2222-4222-8222-222222222222"],
  ])("rejects naming pipeline_run.stub_run_notice for %s", async (_label, id) => {
    setConfig({ pollSeconds: 3, stubNotice: null });
    getRunViewMock.mockResolvedValue(null);

    await expect(renderPage(id)).rejects.toThrow(/pipeline_run\.stub_run_notice/);
    expect(getRunViewMock).not.toHaveBeenCalled();
  });
});

describe("segment error.tsx", () => {
  it("starts with the use client directive", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "..", "[id]", "error.tsx"),
      "utf8",
    );
    expect(source.trimStart().startsWith('"use client"')).toBe(true);
  });

  it("renders PageErrorView with the error message", () => {
    const html = renderToStaticMarkup(
      withSiteChrome(<RunError error={new Error("TEST ONLY boom")} reset={vi.fn()} />),
    );

    expect(html).toContain('data-slot="page-error"');
    expect(html).toContain("TEST ONLY boom");
  });
});
