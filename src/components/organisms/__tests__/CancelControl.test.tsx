// @vitest-environment jsdom
// Task 10.7. Requirements 8.3, 8.4, 8.5, 8.6, 8.7, 8.9, 15.3. All texts and ids are TEST ONLY.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CancelControl } from "../CancelControl";
import type { CancelRunResult } from "@/app/actions/pipeline-run";

const RUN_ID = "TEST ONLY run id";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(cancelAction: (runId: string) => Promise<CancelRunResult>) {
  const onResult = vi.fn();
  render(
    <CancelControl
      cancelButton="TEST ONLY cancel"
      cancelPrompt="TEST ONLY sure?"
      cancelYes="TEST ONLY yes"
      cancelNo="TEST ONLY no"
      runId={RUN_ID}
      cancelAction={cancelAction}
      onResult={onResult}
    />,
  );
  return onResult;
}

describe("CancelControl", () => {
  it("opening and closing the confirmation make no call", () => {
    const cancelAction = vi.fn();
    const onResult = setup(cancelAction);

    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    expect(screen.getByText("TEST ONLY sure?", { selector: "p" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY no" }));

    expect(screen.getByRole("button", { name: "TEST ONLY cancel" })).toBeTruthy();
    expect(cancelAction).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  });

  it("yes calls the action once with the run id and is disabled while pending", async () => {
    let resolve!: (r: CancelRunResult) => void;
    const cancelAction = vi.fn(
      () => new Promise<CancelRunResult>((r) => (resolve = r)),
    );
    const onResult = setup(cancelAction);

    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));

    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "TEST ONLY yes" }) as HTMLButtonElement).disabled,
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    expect(cancelAction).toHaveBeenCalledTimes(1);
    expect(cancelAction).toHaveBeenCalledWith(RUN_ID);

    await act(async () => resolve({ status: "not_found" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
  });

  const results: CancelRunResult[] = [
    { status: "cancelled", message: "TEST ONLY cancelled message" },
    { status: "refused", message: "TEST ONLY refused message" },
    { status: "not_found" },
  ];
  it.each(results)("passes a $status result to onResult unchanged", async (result) => {
    const cancelAction = vi.fn().mockResolvedValue(result);
    const onResult = setup(cancelAction);

    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));

    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    expect(onResult.mock.calls[0][0]).toBe(result);
    expect(cancelAction).toHaveBeenCalledTimes(1);
  });

  it("opening focuses the keep button and closing with it focuses the cancel button", () => {
    setup(vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "TEST ONLY no" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY no" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "TEST ONLY cancel" }));
  });

  it("yes moves no focus to the cancel button", async () => {
    const onResult = setup(vi.fn().mockResolvedValue({ status: "cancelled", message: "TEST ONLY m" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY yes" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "TEST ONLY cancel" }));
  });
});
