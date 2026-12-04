// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ValidityLadderFull } from "../ValidityLadderFull";

afterEach(cleanup);

const rungLabels = {
  0: "TEST ONLY r0",
  1: "TEST ONLY r1",
  2: "TEST ONLY r2",
  3: "TEST ONLY r3",
  4: "TEST ONLY r4",
  5: "TEST ONLY r5",
} as const;

function renderLadder(maxRungNote?: string) {
  return render(
    <ValidityLadderFull
      tier={2}
      rungLabels={rungLabels}
      humanGate="TEST ONLY gate"
      disclaimer="TEST ONLY disclaimer"
      maxRungNote={maxRungNote}
    />,
  );
}

describe("ValidityLadderFull visual changes", () => {
  it("hatches rungs 4 and 5 only", () => {
    const { container } = renderLadder();
    container.querySelectorAll<HTMLElement>("[data-slot=validity-rung]").forEach((li) => {
      expect(li.className.includes("rung-hatched")).toBe(Number(li.dataset.rung) >= 4);
    });
  });

  it("keeps rung order and the separator between rung 4 and rung 3", () => {
    const { container } = renderLadder();
    const items = Array.from(container.querySelectorAll("ol > li")).map(
      (li) => (li as HTMLElement).dataset.rung ?? "gate",
    );
    expect(items).toEqual(["5", "4", "gate", "3", "2", "1"]);
    expect(container.querySelector("[role=separator]")).not.toBeNull();
  });

  it("uses heading as the accessible name of the rung list", () => {
    const { container } = render(
      <ValidityLadderFull
        tier={2}
        rungLabels={rungLabels}
        humanGate="TEST ONLY gate"
        disclaimer="TEST ONLY disclaimer"
        heading="TEST ONLY heading"
      />,
    );
    expect(container.querySelector("ol")?.getAttribute("aria-label")).toBe("TEST ONLY heading");
    cleanup();
    expect(renderLadder().container.querySelector("ol")?.hasAttribute("aria-label")).toBe(false);
  });

  it("shows maxRungNote inside rung 3 only, and not when absent", () => {
    const { container } = renderLadder("TEST ONLY note");
    const notes = container.querySelectorAll("[data-slot=validity-max-rung-note]");
    expect(notes).toHaveLength(1);
    expect(notes[0].closest("[data-slot=validity-rung]")?.getAttribute("data-rung")).toBe("3");
    cleanup();
    expect(renderLadder().container.querySelector("[data-slot=validity-max-rung-note]")).toBeNull();
  });

  it("marks the reached rung with accent-mark and aria-current, one marker per rung for the narrow list", () => {
    const { container } = renderLadder();
    const current = container.querySelectorAll("[aria-current=step]");
    expect(current).toHaveLength(1);
    expect((current[0] as HTMLElement).dataset.rung).toBe("2");
    expect(current[0].className).toContain("border-accent-mark");
    expect(container.querySelectorAll("[data-slot=rung-marker]")).toHaveLength(5);
    container.querySelectorAll("[data-slot=rung-marker]").forEach((m) => {
      expect(m.getAttribute("aria-hidden")).toBe("true");
    });
  });

  it("draws the human gate as a heavy rule, dashed from the wide layout", () => {
    const { container } = renderLadder();
    const gate = container.querySelector("[data-slot=validity-human-gate]") as HTMLElement;
    expect(gate.className).toContain("border-y-4");
    expect(gate.className).toContain("@min-[600px]:border-dashed");
    expect(gate.className).toContain("@min-[600px]:border-l-4");
  });
});
