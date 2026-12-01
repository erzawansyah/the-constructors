// @vitest-environment jsdom
// Task 6.4. Requirements 2.11, 15.7. All stored values are TEST ONLY.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SignOutButton } from "../SignOutButton";
import {
  PENDING_REQUEST_KEY,
  savePendingRequest,
} from "@/lib/pending-request/pending-request";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("SignOutButton", () => {
  it("clears the Pending_Request and calls the action once, writing no cookie or localStorage", async () => {
    savePendingRequest(window.sessionStorage, {
      requestText: "TEST ONLY request",
      creatorRole: "scientist",
    });
    expect(window.sessionStorage.getItem(PENDING_REQUEST_KEY)).not.toBeNull();

    const cookieSet = vi.fn();
    vi.spyOn(document, "cookie", "set").mockImplementation(cookieSet);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const action = vi.fn();

    render(<SignOutButton label="TEST ONLY sign out" action={action} />);
    fireEvent.click(screen.getByRole("button", { name: "TEST ONLY sign out" }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(window.sessionStorage.getItem(PENDING_REQUEST_KEY)).toBeNull();
    expect(cookieSet).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
