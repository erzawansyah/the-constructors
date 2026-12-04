// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  usePathname: () => "/dev/components",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { withSiteChrome } from "@/components/templates/__tests__/site-chrome-fixture";

import ComponentGalleryPage from "./page";
import * as samples from "./samples";

const dir = __dirname;

beforeAll(() => {
  class ResizeObserverStub {
    observe() { }
    unobserve() { }
    disconnect() { }
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => {
  vi.unstubAllEnvs();
  notFoundMock.mockClear();
});

describe("component gallery page", () => {
  it("calls notFound() in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => ComponentGalleryPage()).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("renders in development without calling notFound()", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    expect(notFoundMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("TEST ONLY");
  });
});

describe("run-screen gallery samples (Requirements 13.6, 12.1)", () => {
  it("renders every run-screen sample with TEST ONLY text", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const text = container.textContent ?? "";
    const expected = [
      ...samples.runStateChips.map((c) => c.label),
      samples.stageList.heading,
      samples.stageList.currentStepLabel,
      ...samples.stageList.items.map((i) => i.name),
      samples.stubNoticeText,
      samples.runNotFound.text,
      samples.runList.heading,
      samples.emptyRunList.emptyText,
      ...samples.runList.runs.map((r) => r.statusLabel),
    ];
    for (const s of expected) {
      expect(s).toContain("TEST ONLY");
      expect(text).toContain(s);
    }
    expect(notFoundMock).not.toHaveBeenCalled();
  });

  it("covers every tone and all ten stage statuses", () => {
    expect(new Set(samples.runStateChips.map((c) => c.tone)).size).toBe(5);
    expect(samples.stageList.items).toHaveLength(10);
    expect(samples.terminalPanels.map((p) => p.terminal.kind)).toEqual(
      expect.arrayContaining(["succeeded", "early_end", "failed", "cancelled"]),
    );
  });
});

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;

function collectStrings(value: unknown, path: string, out: Array<[string, string]>) {
  if (typeof value === "string") {
    out.push([path, value]);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => collectStrings(v, `${path}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectStrings(v, `${path}.${k}`, out);
  }
  // numbers, booleans, null: exempt
}

describe("gallery samples", () => {
  it("every sample string carries the TEST ONLY marker", () => {
    const strings: Array<[string, string]> = [];
    for (const [name, value] of Object.entries(samples)) collectStrings(value, name, strings);
    expect(strings.length).toBeGreaterThan(20);

    // Enumerated values are not text; tierAfter is the suffix half of a
    // before/after pair whose "before" half carries the marker.
    const enumKeys = /\.(sourceType|kind|status|creatorRole|tone|icon|stage|state|currentStage|key)$/;
    const unmarked = strings.filter(([path, s]) => {
      if (enumKeys.test(path) || path === "atomSamples.tierAfter") return false;
      // Machine-readable timestamps are not text; URL tokens use the hyphenated marker.
      if (ISO_TIMESTAMP.test(s)) return false;
      return !s.includes("TEST ONLY") && !s.includes("TEST-ONLY");
    });
    expect(unmarked).toEqual([]);
  });

});

describe("gallery source imports", () => {
  const files = ["page.tsx", "GalleryInteractive.tsx", "samples.ts"];
  const forbidden = [
    /copy-text|\/copy["']|lib\/copy|copy\(/,
    /lib\/config|config\/loader|app-config/,
    /@\/agents|\/agents\//,
    /service-role|supabase\/admin|SUPABASE_SECRET_KEY/,
  ];

  for (const file of files) {
    it(`${file} imports no copy helper, config loader, agents or service-role module`, () => {
      const source = readFileSync(join(dir, file), "utf8");
      const importLines = source
        .split("\n")
        .filter((l) => /^\s*(import|export)\b.*from\s|^\s*from\s|require\(|import\(/.test(l));
      for (const pattern of forbidden) {
        expect(importLines.filter((l) => pattern.test(l))).toEqual([]);
      }
    });
  }
});

describe("visual-committee gallery samples (FR-VIS-34)", () => {
  it("renders the bench and floor card samples, all marked TEST ONLY", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const text = container.textContent ?? "";
    const expected = [
      ...samples.committeeBenches.flatMap((b) => [
        b.heading,
        ...b.items.flatMap((i) => [i.memberName, i.roleName, i.statusLabel]),
      ]),
      ...samples.floorCards.flatMap((c) => [c.memberName, c.statusLabel]),
    ];
    for (const s of expected) {
      expect(s).toContain("TEST ONLY");
      expect(text).toContain(s);
    }
  });

  it("covers all ten stage statuses in the benches and all seven seat states", () => {
    const statuses = new Set(
      samples.committeeBenches.flatMap((b) => b.items.map((i) => i.status)),
    );
    expect(statuses.size).toBe(10);
    expect(new Set(samples.memberSeatSamples.map((s) => s.state)).size).toBe(7);
  });

  it("shows each seat sample in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const seats = container.querySelectorAll('[data-slot="member-portrait"]');
    const inDark = [...seats].filter((s) => s.closest(".dark") !== null);
    expect(inDark.length).toBeGreaterThanOrEqual(samples.memberSeatSamples.length);
  });
});

describe("visual-committee Tier B run-page gallery samples", () => {
  it("renders Minutes, step progress, the cancelled stage body and the layout, in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const minutes = [...container.querySelectorAll('[data-slot="minutes-list"]')];
    expect(minutes.length).toBeGreaterThanOrEqual(4);
    expect(minutes.some((m) => m.closest(".dark") !== null)).toBe(true);
    // Not started items are left out: 3 started of 8.
    expect(minutes[0].querySelectorAll("li")).toHaveLength(3);
    // One summary shown, one entry without a summary.
    expect(minutes[0].querySelectorAll("p")).toHaveLength(1);
    const text = container.textContent ?? "";
    expect(text).toContain("TEST ONLY Step 3 of 8");
    expect(text).toContain(`TEST ONLY Stopped at the ${samples.cancelledOutcome.stageRoleName} step.`);
    expect(
      [...container.querySelectorAll('[data-slot="bench-text"]')].some((e) => e.className.includes("sr-only")),
    ).toBe(true);
  });

  it("marks every new sample string TEST ONLY", () => {
    const strings = [
      samples.stepProgressTemplate,
      samples.cancelledStageTemplate,
      samples.minutesSample.heading,
      ...samples.minutesSample.items.flatMap((i) => [i.memberName, i.roleName, i.statusLabel, i.summary ?? "TEST ONLY"]),
      samples.cancelledOutcome.cancelledLabel,
      samples.cancelledOutcome.stageRoleName,
      samples.stepProgressFloorCard.memberName,
      samples.runPageLayout.bench.heading,
    ];
    for (const s of strings) expect(s).toContain("TEST ONLY");
    expect(samples.runPageLayout.bench.stepProgressTemplate).toContain("TEST ONLY");
    for (const s of [
      samples.runPageFinished.bench.heading,
      samples.runPageFinished.bench.stepProgressTemplate,
      samples.runPageFinished.minutes.heading,
      ...samples.runPageFinished.bench.items.flatMap((i) => [i.memberName, i.roleName, i.statusLabel]),
    ]) {
      expect(s).toContain("TEST ONLY");
    }
  });

  it("renders every bench as one row of eight seats in order, with sr-only text and the progress text", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const benches = [...container.querySelectorAll('[data-slot="committee-bench"]')];
    expect(benches.length).toBeGreaterThanOrEqual(5);
    expect(container.querySelectorAll("[data-collapsed], [data-slot=bench-more]")).toHaveLength(0);
    for (const bench of benches) {
      expect(bench.querySelectorAll("ol")).toHaveLength(1);
      for (const li of bench.querySelectorAll("li")) {
        expect(li.querySelector('[data-slot="bench-text"]')?.className).toContain("sr-only");
      }
      expect(bench.querySelectorAll('[aria-current="step"]').length).toBeLessThanOrEqual(1);
      expect(bench.querySelector('[data-slot="bench-step"]')?.textContent).toMatch(/^TEST ONLY Step \d of \d$/);
    }
    const layoutBench = benches.find((b) => b.getAttribute("aria-label") === samples.runPageLayout.bench.heading)!;
    expect([...layoutBench.querySelectorAll("li")].map((l) => l.getAttribute("data-stage"))).toEqual(
      samples.runPageLayout.bench.items.map((i) => i.key),
    );
    expect(layoutBench.querySelector('[aria-current="step"]')?.getAttribute("data-stage")).toBe("item_writer");
    expect(layoutBench.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 3 of 8");
  });

  it("shows the finished layout: the Reporter at step 8 of 8 and the Minutes at full width, in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const layouts = [...container.querySelectorAll('[data-slot="gallery-finished-layout"]')];
    expect(layouts).toHaveLength(2);
    expect(layouts.some((l) => l.closest(".dark") !== null)).toBe(true);
    for (const layout of layouts) {
      const detail = layout.querySelector('[data-slot="bench-detail"]')!;
      expect(detail.getAttribute("data-stage")).toBe("reporter");
      expect(detail.querySelector('[data-slot="bench-step"]')?.textContent).toBe("TEST ONLY Step 8 of 8");
      expect(layout.querySelectorAll('[aria-current="step"]')).toHaveLength(0);
      expect(layout.querySelector('[data-slot="minutes-list"]')?.parentElement).toBe(layout);
      expect(layout.querySelector('[class*="grid-cols"]')).toBeNull();
    }
  });
});

describe("Committee in Color part C gallery samples", () => {
  it("shows the restyled components in light and dark, the ladder at both widths and a wide report table", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    for (const selector of [
      '[data-slot="ladder-narrow"] [data-slot="validity-ladder-full"]',
      '[data-slot="ladder-wide"] [data-slot="validity-ladder-full"]',
      '[data-slot="report-table-scroll"]',
      '[data-slot="stage-chip"]',
      '[data-slot="floor-card"]',
      '[data-slot="catalog-card"]',
    ]) {
      const found = [...container.querySelectorAll(selector)];
      expect(found.some((e) => e.closest(".dark") === null), selector).toBe(true);
      expect(found.some((e) => e.closest(".dark") !== null), selector).toBe(true);
    }
    expect(container.textContent).toContain(samples.reportSectionSample.heading);
  });

  it("marks the new sample strings TEST ONLY", () => {
    const strings = [
      samples.reportSectionSample.heading,
      ...samples.reportSectionSample.columns,
      ...Object.values(samples.reportDroppedSample.memberNames),
      ...Object.values(samples.reportDroppedSample.labels.table),
    ];
    for (const s of strings) expect(s).toContain("TEST ONLY");
  });
});

describe("report and review restyle gallery samples", () => {
  it("shows the report header, evidence card, member chip and disclaimer box in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    for (const selector of [
      '[data-slot="report-header"]',
      '[data-slot="report-ladder-card"]',
      '[data-slot="evidence-card"]',
      '[data-slot="disclaimer-box"]',
      '[data-slot="stage-chip"]',
    ]) {
      const found = [...container.querySelectorAll(selector)];
      expect(found.some((e) => e.closest(".dark") === null), selector).toBe(true);
      expect(found.some((e) => e.closest(".dark") !== null), selector).toBe(true);
    }
  });

  it("shows the review header, dimension cards, item rows and publish form in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    for (const selector of [
      '[data-slot="review-header"]',
      '[data-slot="dimension-warning"]',
      '[data-slot="review-dimension"]',
      '[data-slot="item-edit-row"]',
      '[data-slot="publish-form"]',
      '[data-slot="rename-scale-form"]',
    ]) {
      const found = [...container.querySelectorAll(selector)];
      expect(found.some((e) => e.closest(".dark") === null), selector).toBe(true);
      expect(found.some((e) => e.closest(".dark") !== null), selector).toBe(true);
    }
  });

  it("marks the new sample strings TEST ONLY", () => {
    const h = samples.reportHeaderSample;
    const strings = [
      h.heading, h.scaleName, h.humanGate, h.maxRungNote, h.ladderHeading, h.screeningDisclaimer,
      h.businessDisclaimer, h.tierNote, h.backToRun.label, h.reviewLink.label, h.exportLink.label, h.printLabel,
      samples.evidenceCardSample.title, samples.evidenceCardSample.memberName, samples.evidenceCardSample.statement,
      ...samples.evidenceCardSample.facts.map((f) => f.label),
    ];
    for (const s of strings) expect(s).toContain("TEST ONLY");
  });
});

describe("app shell gallery samples (app-shell-design)", () => {
  it("shows the header, footer, toggle, brand, committee stack and catalog heading row in light and dark", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { container } = render(withSiteChrome(<ComponentGalleryPage />));
    const samplesRoot = [
      container.querySelector('[data-slot="shell-samples-light"]'),
      container.querySelector('[data-slot="shell-samples-dark"]'),
    ];
    expect(samplesRoot[0]?.closest(".dark")).toBeNull();
    expect(samplesRoot[1]?.classList.contains("dark")).toBe(true);
    for (const root of samplesRoot) {
      for (const slot of [
        "page-shell-header",
        "page-shell-footer",
        "theme-toggle",
        "brand-mark",
        "nav-link",
        "committee-stack",
        "catalog-heading-row",
        "catalog-empty",
        "catalog-error",
      ]) {
        expect(root?.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull();
      }
      // The sample provider's texts, not the real site texts.
      expect(root?.textContent).toContain(samples.siteChromeSample.brand);
      expect(root?.textContent).toContain(samples.siteChromeSample.footerSource);
    }
    expect(container.querySelectorAll('[data-slot="catalog-search"]').length).toBeGreaterThanOrEqual(1);
  });

  it("marks the new sample strings TEST ONLY", () => {
    const strings = [
      ...Object.values(samples.siteChromeSample),
      samples.shellSample.navLabel,
      samples.shellSample.footerLink,
      samples.shellSample.committeeNote,
      samples.shellSample.catalogHeading,
      samples.shellSample.catalogEmpty,
      samples.shellSample.catalogError,
      samples.shellSample.search.label,
      samples.shellSample.search.placeholder,
      samples.shellSample.search.buttonLabel,
      samples.measureBox.eyebrow,
      samples.measureBox.committeeNote,
    ];
    for (const s of strings) expect(s).toContain("TEST ONLY");
  });
});
