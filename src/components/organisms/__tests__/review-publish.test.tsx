// @vitest-environment jsdom
// report-and-review task 11.2. FR-REV-02, FR-REV-17, FR-REV-18, FR-REV-22, FR-REV-24.
// All texts and ids are TEST ONLY.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReviewAction } from "@/components/molecules/ItemEditRow";
import type { ReviewErrorCode } from "@/lib/review/state";
import { PublishForm } from "../PublishForm";
import { ReviewHeader } from "../ReviewHeader";

afterEach(() => cleanup());

const ERRORS = new Proxy({} as Record<ReviewErrorCode, string>, {
  get: (_t, code) => `T-ERR-${String(code)}`,
});

function form(role: "scientist" | "business", run?: ReviewAction) {
  const action = vi.fn<ReviewAction>(run ?? (async () => ({ status: "ok" })));
  const view = render(
    <PublishForm
      scaleId="T-SCALE"
      updatedAt="T-TOKEN"
      role={role}
      policySentence="T-POLICY"
      confirmLabel="T-CONFIRM"
      publishLabel="T-PUBLISH"
      hideResults={{ legend: "T-LEGEND", shown: "T-SHOWN", hidden: "T-HIDDEN" }}
      errorTexts={ERRORS}
      action={action}
    />,
  );
  return { action, view };
}

describe("PublishForm", () => {
  it("a Scientist form has no hide-results control", () => {
    form("scientist");
    expect(screen.queryByText("T-LEGEND")).toBeNull();
    expect(document.querySelector('input[name="hide_results"]')).toBeNull();
  });

  it("a Business form has both hide-results options", () => {
    form("business");
    expect(screen.getByLabelText("T-SHOWN")).toBeTruthy();
    expect(screen.getByLabelText("T-HIDDEN")).toBeTruthy();
  });

  it("carries no data_policy field", () => {
    const { view } = form("business");
    expect(view.container.querySelector('[name="data_policy"]')).toBeNull();
  });

  it("disables the button until the box is ticked", () => {
    form("scientist");
    const button = screen.getByRole("button", { name: "T-PUBLISH" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("T-CONFIRM"));
    expect(button.disabled).toBe(false);
  });

  it("submits the token, the confirmation and the Business choice", async () => {
    const { action } = form("business");
    fireEvent.click(screen.getByLabelText("T-HIDDEN"));
    fireEvent.click(screen.getByLabelText("T-CONFIRM"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-PUBLISH" }));
    });
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const data = action.mock.calls[0][1];
    expect(data.get("updated_at")).toBe("T-TOKEN");
    expect(data.get("confirm")).toBe("yes");
    expect(data.get("hide_results")).toBe("hidden");
    expect(data.has("data_policy")).toBe(false);
  });

  it("shows the refusal text of a code", async () => {
    form("scientist", async () => ({ status: "error", code: "publish_dimension_empty" }));
    fireEvent.click(screen.getByLabelText("T-CONFIRM"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-PUBLISH" }));
    });
    await waitFor(() => expect(screen.getByText("T-ERR-publish_dimension_empty")).toBeTruthy());
  });
});

describe("ReviewHeader", () => {
  it("shows the name as text, both disclaimers, the tier note and the report link", () => {
    const { container } = render(
      <ReviewHeader
        name="TEST ONLY <i>name</i>"
        tier={2}
        badgeLabel="T-LABEL"
        badgeTemplate="T-RUNG {rung} {label}"
        disclaimers={["T-SCREEN", "T-BUSINESS"]}
        tierNote="T-NOTE"
        report={{ href: "/runs/T/report", label: "T-REPORT" }}
        renameSlot={<span>T-RENAME</span>}
      />,
    );
    expect(container.querySelector("i")).toBeNull();
    expect(screen.getByText("T-SCREEN")).toBeTruthy();
    expect(screen.getByText("T-BUSINESS")).toBeTruthy();
    expect(screen.getByText("T-NOTE")).toBeTruthy();
    expect(screen.getByRole("link", { name: "T-REPORT" }).getAttribute("href")).toBe("/runs/T/report");
    expect(container.querySelector('[data-slot="mono-number"]')?.textContent).toBe("2");
  });

  it("omits the report link when the run has no report", () => {
    render(
      <ReviewHeader
        name="TEST ONLY"
        tier={0}
        badgeLabel="T-LABEL"
        badgeTemplate="T-RUNG {rung} {label}"
        disclaimers={["T-SCREEN"]}
        tierNote="T-NOTE"
        report={null}
        renameSlot={null}
      />,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });
});
