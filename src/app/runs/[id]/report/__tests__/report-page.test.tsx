/**
 * Report page (report-and-review task 9.5). `server-only` is mocked; the read
 * model is mocked. Config and copy come from a temporary APP_CONFIG_DIR built
 * from the committed files with every null `report.*` and `review.*` text and
 * `run_page`/`pipeline_run` key filled with TEST ONLY text. Nothing is written
 * to `app-config/`.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import YAML from "yaml";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/report/read-model", () => ({ getReportView: vi.fn() }));

import { TEST_ONLY_RUN_REPORT, TEST_RUN_ID, TEST_SCALE_ID } from "@/agents/reporter/__tests__/fixtures";
import { clearConfigCache } from "@/lib/config";
import { readCommittedConfigText, useTempDirs } from "@/lib/config/__tests__/fixtures";
import { getReportView } from "@/lib/report/read-model";
import { withSiteChrome } from "@/components/templates/__tests__/site-chrome-fixture";

import ReportError from "../error";
import ReportPage from "../page";

const temp = useTempDirs();
const viewMock = vi.mocked(getReportView);

type Tree = Record<string, Record<string, unknown>>;

function fillNulls(section: Record<string, unknown>, prefix: string): void {
  for (const [key, value] of Object.entries(section)) {
    if (value === null) section[key] = `TEST ONLY ${prefix}.${key}`; // TEST ONLY
  }
}

function setConfig(opts: { decimals: number | null; nullKey?: string } = { decimals: 2 }): void {
  const copy = YAML.parse(readCommittedConfigText("copy")) as Tree;
  fillNulls(copy.report, "report");
  fillNulls(copy.review, "review");
  // review.dimension_minimum_warning needs its placeholders when it is set.
  copy.review.dimension_minimum_warning = "TEST ONLY {dimension} {count} {minimum}"; // TEST ONLY
  copy.run_page.not_found = "TEST ONLY run not found"; // TEST ONLY
  if (opts.nullKey !== undefined) copy.report[opts.nullKey] = null;
  const runtime = YAML.parse(readCommittedConfigText("runtime")) as Tree;
  runtime.ui.report_decimals = opts.decimals; // TEST ONLY
  vi.stubEnv("APP_CONFIG_DIR", temp.writeConfigDir({ copy, runtime }));
  clearConfigCache();
}

async function render(id: string): Promise<string> {
  return renderToStaticMarkup(withSiteChrome(await ReportPage({ params: Promise.resolve({ id }) })));
}

beforeEach(() => viewMock.mockReset());
afterEach(() => vi.unstubAllEnvs());

describe("ReportPage", () => {
  it("shows the same not-found markup for a bad id and for another user's run", async () => {
    setConfig();
    viewMock.mockResolvedValue({ kind: "not_found" });
    const a = await render("not-a-uuid");
    const b = await render(TEST_RUN_ID);
    expect(a).toContain("TEST ONLY run not found");
    expect(a).toBe(b);
  });

  it("shows the unavailable text with a link back to the run", async () => {
    setConfig();
    viewMock.mockResolvedValue({ kind: "unavailable", runStatus: "running" });
    const html = await render(TEST_RUN_ID);
    expect(html).toContain("No report is available for this run.");
    expect(html).toContain(`href="/runs/${TEST_RUN_ID}"`);
  });

  it("renders every section in order with one h1 for a ready report", async () => {
    setConfig();
    viewMock.mockResolvedValue({
      kind: "ready",
      report: structuredClone(TEST_ONLY_RUN_REPORT),
      scaleId: TEST_SCALE_ID,
      validityTier: 3,
      edits: [],
      scaleExists: true,
    });
    const html = await render(TEST_RUN_ID);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // One main landmark: the page content sits in PageShell's main (app-shell-design).
    expect(html.match(/<main/g)).toHaveLength(1);
    const ids = ["framework", "existing-scales", "items", "reserve", "dropped", "panel", "structural", "rehearsal", "decisions", "questions", "models", "config", "edits"];
    const positions = ids.map((id) => html.indexOf(`id="${id}"`));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
    expect(html).toContain(`href="/dashboard/scales/${TEST_SCALE_ID}"`);
    expect(html).toContain(`/runs/${TEST_RUN_ID}/report/export`);
  });

  it("links each pill in the table of contents to a section that exists, in page order, hidden in print", async () => {
    setConfig();
    viewMock.mockResolvedValue({
      kind: "ready",
      report: structuredClone(TEST_ONLY_RUN_REPORT),
      scaleId: TEST_SCALE_ID,
      validityTier: 3,
      edits: [],
      scaleExists: true,
    });
    const html = await render(TEST_RUN_ID);
    const nav = /<nav data-slot="report-toc" data-print="hide"[^>]*>([\s\S]*?)<\/nav>/.exec(html);
    expect(nav).not.toBeNull();
    const targets = [...(nav?.[1] ?? "").matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(targets.length).toBeGreaterThanOrEqual(12);
    const positions = targets.map((id) => html.indexOf(`<section id="${id}"`));
    expect(positions.every((p) => p >= 0), targets.join(",")).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });

  it("labels the link to the scale page with report.scale_page_link, not the scale page's report link", async () => {
    setConfig();
    viewMock.mockResolvedValue({
      kind: "ready",
      report: structuredClone(TEST_ONLY_RUN_REPORT),
      scaleId: TEST_SCALE_ID,
      validityTier: 3,
      edits: [],
      scaleExists: true,
    });
    const html = await render(TEST_RUN_ID);
    const copyDoc = YAML.parse(readCommittedConfigText("copy")) as Tree;
    const link = new RegExp(`href="/dashboard/scales/${TEST_SCALE_ID}"[^>]*>([^<]*)<`).exec(html);
    expect(link?.[1]).toBe(copyDoc.report.scale_page_link);
    expect(html).not.toContain(String(copyDoc.review.report_link));
  });

  it("omits the review link when the scale is gone", async () => {
    setConfig();
    viewMock.mockResolvedValue({
      kind: "ready",
      report: structuredClone(TEST_ONLY_RUN_REPORT),
      scaleId: TEST_SCALE_ID,
      validityTier: 3,
      edits: [],
      scaleExists: false,
    });
    expect(await render(TEST_RUN_ID)).not.toContain("/dashboard/scales/");
  });

  it("rejects naming a null report copy key", async () => {
    setConfig({ decimals: 2, nullKey: "heading" });
    await expect(render(TEST_RUN_ID)).rejects.toThrow(/report\.heading/);
  });

  it("rejects naming ui.report_decimals when it is null", async () => {
    setConfig({ decimals: null });
    await expect(render(TEST_RUN_ID)).rejects.toThrow(/report_decimals/);
  });
});

describe("ReportError", () => {
  it("is a client segment error that shows the error message", () => {
    const html = renderToStaticMarkup(
      withSiteChrome(ReportError({ error: new Error("TEST ONLY failure"), reset: () => { } })),
    );
    expect(html).toContain("TEST ONLY failure");
  });
});
