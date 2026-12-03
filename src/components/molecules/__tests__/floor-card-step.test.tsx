// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FloorCard } from "../FloorCard";

afterEach(cleanup);

const base = {
  stage: "item_writer",
  memberName: "TEST ONLY member",
  roleName: "TEST ONLY role",
  eyebrow: "TEST ONLY eyebrow",
  statusLabel: "TEST ONLY status",
  state: "working",
} as const;

describe("FloorCard stepProgress", () => {
  it("renders stepProgress in the card when given", () => {
    const { container } = render(<FloorCard {...base} stepProgress="TEST ONLY step" />);
    expect(container.querySelector("[data-slot=floor-step-progress]")?.textContent).toBe("TEST ONLY step");
  });

  it("renders nothing for it when omitted", () => {
    const { container } = render(<FloorCard {...base} />);
    expect(container.querySelector("[data-slot=floor-step-progress]")).toBeNull();
  });
});
