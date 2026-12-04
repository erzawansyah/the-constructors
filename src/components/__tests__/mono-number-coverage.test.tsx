// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CatalogCard } from "../molecules/CatalogCard";
import { DimensionFeedback } from "../molecules/DimensionFeedback";
import { ProgressBar } from "../molecules/ProgressBar";
import { ShareLinkRow } from "../molecules/ShareLinkRow";
import { ValidityLadderFull } from "../molecules/ValidityLadderFull";
import { DashboardList } from "../organisms/DashboardList";
import { ResultView } from "../organisms/ResultView";
import { ScaleDetail } from "../organisms/ScaleDetail";

// Feature: ui-shell, MonoNumber coverage (Requirements 2.2, 13.5, 9.14).
// All sample texts below are TEST ONLY; real text comes from copy-text.yaml.
afterEach(cleanup);

const COMPONENTS_DIR = join(process.cwd(), "src", "components");
const LAYERS = ["atoms", "molecules", "organisms"] as const;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== "__tests__") out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const layerFiles = LAYERS.flatMap((layer) => sourceFiles(join(COMPONENTS_DIR, layer))).map(
  (file) => ({ path: relative(process.cwd(), file).replaceAll("\\", "/"), text: readFileSync(file, "utf8") }),
);

describe("static scan of atoms, molecules and organisms", () => {
  it("finds the layer files", () => {
    expect(layerFiles.length).toBeGreaterThan(10);
  });

  it("formats no number inline (toFixed, toLocaleString, NumberFormat, toPrecision)", () => {
    const pattern = /\.toFixed\(|\.toLocaleString\(|Intl\.NumberFormat|\.toPrecision\(/;
    const offenders: string[] = [];
    for (const file of layerFiles) {
      file.text.split("\n").forEach((line, index) => {
        if (pattern.test(line)) offenders.push(`${file.path}:${index + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("imports MonoNumber in every component that renders a metric", () => {
    const required = [
      "src/components/atoms/TierBadge.tsx",
      "src/components/molecules/ProgressBar.tsx",
      "src/components/molecules/CatalogCard.tsx",
      "src/components/molecules/DimensionFeedback.tsx",
      "src/components/molecules/ValidityLadderFull.tsx",
      "src/components/molecules/ShareLinkRow.tsx",
      "src/components/organisms/ScaleDetail.tsx",
    ];
    for (const path of required) {
      const file = layerFiles.find((candidate) => candidate.path === path);
      expect(file, path).toBeDefined();
      expect(file?.text, path).toMatch(/import \{ MonoNumber \} from "@\/components\/atoms\/MonoNumber"|import \{ MonoNumber \} from "\.\/MonoNumber"/);
    }
  });

  it("ResultView and DashboardList reach numbers only through MonoNumber components", () => {
    const result = layerFiles.find((f) => f.path.endsWith("ResultView.tsx"));
    const dashboard = layerFiles.find((f) => f.path.endsWith("DashboardList.tsx"));
    expect(result?.text).toContain("<ProgressBar");
    expect(result?.text).toContain("<DimensionFeedback");
    expect(dashboard?.text).toContain("<ValidityBadge");
  });
});

/** Every given number is shown, and only inside a MonoNumber element. */
function expectOnlyInMono(container: HTMLElement, numbers: readonly (number | string)[]) {
  const mono = Array.from(container.querySelectorAll('[data-slot="mono-number"]')).map(
    (el) => el.textContent,
  );
  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[data-slot="mono-number"]').forEach((el) => el.remove());
  const outside = clone.textContent;
  for (const value of numbers) {
    const text = String(value);
    expect(mono, `MonoNumber for ${text}`).toContain(text);
    expect(outside, `${text} rendered outside MonoNumber`).not.toContain(text);
  }
}

describe("render checks: every metric number is inside MonoNumber", () => {
  it("ProgressBar", () => {
    const { container } = render(
      <ProgressBar
        current={7391}
        total={8642}
        template="Item {a} of {b}"
        templateName="test.template"
        placeholders={{ current: "a", total: "b" }}
      />,
    );
    expectOnlyInMono(container, [7391, 8642]);
  });

  it("CatalogCard (app-built)", () => {
    const { container } = render(
      <CatalogCard
        sourceType="app_built"
        name="TEST ONLY scale"
        responseCount={7391}
        normsTarget={8642}
        countTemplate="{count} of {target} responses"
        takeLabel="TEST ONLY take"
        tier={3}
        tierLabel="TEST ONLY label"
        badgeTemplate="Rung {rung} of 5 · {label}"
      />,
    );
    expectOnlyInMono(container, [7391, 8642, 3]);
  });

  it("DimensionFeedback tier 1 and tiers 2 and 3", () => {
    const tier1 = render(
      <DimensionFeedback dimensionName="TEST ONLY dim" tier={1} ownMean={3.7391} tierText="TEST ONLY text" />,
    );
    expectOnlyInMono(tier1.container, [3.7391]);
    cleanup();
    const tier2 = render(
      <DimensionFeedback
        dimensionName="TEST ONLY dim"
        tier={2}
        percentile={6827}
        percentileTemplate="{dimension} at {percentile}"
        comparisonCount={5139}
        tierTemplate="Compared with {count} people"
      />,
    );
    expectOnlyInMono(tier2.container, [6827, 5139]);
  });

  it("ResultView scores and hidden bodies", () => {
    const normsProgress = { count: 7391, target: 8642, template: "{count} of {target}" };
    const scores = render(
      <ResultView
        disclaimer="TEST ONLY disclaimer"
        body={{
          kind: "scores",
          sections: [
            { dimensionName: "TEST ONLY a", tier: 1, ownMean: 4.2517, tierText: "TEST ONLY" },
            {
              dimensionName: "TEST ONLY b",
              tier: 3,
              percentile: 6827,
              percentileTemplate: "{dimension} {percentile}",
              comparisonCount: 5139,
              tierTemplate: "{count} people",
            },
          ],
          normsProgress,
          share: null,
        }}
      />,
    );
    expectOnlyInMono(scores.container, [4.2517, 6827, 5139, 7391, 8642]);
    cleanup();
    const hidden = render(
      <ResultView
        disclaimer="TEST ONLY disclaimer"
        body={{ kind: "hidden", thankYou: "TEST ONLY thanks", normsProgress, share: null }}
      />,
    );
    expectOnlyInMono(hidden.container, [7391, 8642]);
  });

  it("DashboardList badge rung", () => {
    const labels = { "0": "Lzero", "1": "Lone", "2": "Ltwo", "3": "Lthree", "4": "Lfour", "5": "Lfive" };
    const { container } = render(
      <DashboardList
        scales={[{ id: "s1", name: "TEST ONLY scale", status: "published", validityTier: 4 }]}
        statusLabels={{ draft: "Draft", published: "Published", archived: "Archived" } as never}
        emptyText="TEST ONLY empty"
        rungLabels={labels}
        badgeTemplate="Rung {rung} of five · {label}"
      />,
    );
    expectOnlyInMono(container, [4]);
  });

  it("ValidityLadderFull rung numbers", () => {
    const { container } = render(
      <ValidityLadderFull
        tier={2}
        rungLabels={{ 0: "a", 1: "b", 2: "c", 3: "d", 4: "e", 5: "f" }}
        humanGate="GATE"
        disclaimer="DISC"
      />,
    );
    const rungs = Array.from(container.querySelectorAll('[data-slot="validity-rung"]'));
    expect(rungs).toHaveLength(5);
    for (const rung of rungs) {
      const mono = rung.querySelector('[data-slot="mono-number"]');
      expect(mono?.textContent).toBe(rung.getAttribute("data-rung"));
    }
  });

  it("ShareLinkRow counts", () => {
    const { container } = render(
      <ShareLinkRow
        url="https://example.test/s/TEST-ONLY"
        active
        useCount={7391}
        expiresAt={null}
        maxUses={8642}
        labels={{
          active: "A",
          inactive: "I",
          useCount: "Uses",
          expiresAt: "Expires",
          maxUses: "Max",
          notSet: "Not set",
        }}
      />,
    );
    expectOnlyInMono(container, [7391, 8642]);
  });

  it("ScaleDetail response count and option values", () => {
    const { container } = render(
      <ScaleDetail
        scale={{
          name: "TEST ONLY scale",
          constructName: "TEST ONLY construct",
          dimensions: ["TEST ONLY dim"],
          items: [{ id: "i1", text: "TEST ONLY item", dimension: "TEST ONLY dim" }],
          responseFormat: { options: [{ value: 7, label: "TEST ONLY seven" }] },
          status: "published",
          statusLabel: "Published",
          dataPolicy: "research",
          hideResults: false,
          responseCount: 7391,
          validityTier: 3,
          creatorRole: "scientist",
        }}
        ladderLabels={{ rungLabels: { 0: "a", 1: "b", 2: "c", 3: "d", 4: "e", 5: "f" }, humanGate: "GATE" }}
        labels={{
          dimensionsHeading: "TEST ONLY dimensions",
          itemsHeading: "TEST ONLY items",
          responseCountLabel: "TEST ONLY responses",
          dataPolicy: "TEST ONLY policy",
          results: "TEST ONLY results",
        }}
        disclaimer="DISC"
      />,
    );
    const mono = Array.from(container.querySelectorAll('[data-slot="mono-number"]')).map(
      (el) => el.textContent,
    );
    expect(mono).toContain("7391");
    expect(mono).toContain("7");
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[data-slot="mono-number"]').forEach((el) => el.remove());
    expect(clone.textContent).not.toContain("7391");
  });
});
