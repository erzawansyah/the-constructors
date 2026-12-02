// @vitest-environment jsdom
// Feature: run-screen, Measure_Box unit tests.
// Requirements 1.2-1.7, 2.1-2.4, 2.7-2.9, 15.3, 15.7.
// Every text below is TEST ONLY; real text comes from copy-text.yaml.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerateResult } from "@/app/actions/generate";
import { signInHref, signUpHref } from "@/lib/auth/auth-links";
import { resolveReturnPath } from "@/lib/auth/return-path";
import {
  PENDING_REQUEST_KEY,
  readPendingRequest,
  savePendingRequest,
} from "@/lib/pending-request/pending-request";
import { MeasureBox } from "../MeasureBox";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const base = {
  heading: "T-HEAD",
  roleLabels: { scientist: "T-SCI", business: "T-BUS" },
  generateLabel: "T-GO",
  validationMessage: "T-INVALID",
  restoredNotice: "T-RESTORED",
  signUpHrefs: { scientist: "/T-SCI-UP", business: "/T-BUS-UP" },
};

type Generate = (text: string, role: "scientist" | "business") => Promise<GenerateResult>;

let cookieSet: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() { }
      unobserve() { }
      disconnect() { }
    };
  }
});

beforeEach(() => {
  push.mockClear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  cookieSet = vi.spyOn(Document.prototype, "cookie", "set");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function fill(text: string, role: "T-SCI" | "T-BUS" | null) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  if (role !== null) fireEvent.click(screen.getByRole("radio", { name: role }));
}

async function press() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "T-GO" }));
  });
}

function expectNoCookieOrLocalStorageWrite() {
  expect(cookieSet).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
}

describe("MeasureBox signed in", () => {
  it("started clears the store and pushes /runs/<id>", async () => {
    savePendingRequest(window.sessionStorage, { requestText: "T-OLD", creatorRole: "business" });
    const generate = vi.fn<Generate>(async () => ({ status: "started", runId: "T-RUN" }) as GenerateResult);
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-SCI");
    await press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/runs/T-RUN"));
    expect(generate).toHaveBeenCalledWith("T-TOPIC", "scientist");
    expect(window.sessionStorage.getItem(PENDING_REQUEST_KEY)).toBeNull();
    expectNoCookieOrLocalStorageWrite();
  });

  it.each([
    "T-VALIDATION-EMPTY",
    "T-TOO-LONG",
    "T-ACTIVE-LIMIT",
    "T-PAGE-CONFIG",
    "T-START-ERROR",
  ])("refusal %s shows unchanged and keeps text and role", async (message) => {
    const generate = vi.fn<Generate>(async () => ({ status: "refused", message }) as GenerateResult);
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-BUS");
    await press();
    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("T-TOPIC");
    expect(screen.getByRole("radio", { name: "T-BUS" }).getAttribute("aria-checked")).toBe("true");
    expect(push).not.toHaveBeenCalled();
  });

  it("disables Generate while pending", async () => {
    let resolve!: (r: GenerateResult) => void;
    const generate = vi.fn<Generate>(
      () => new Promise<GenerateResult>((r) => { resolve = r; }),
    );
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-SCI");
    await press();
    const button = screen.getByRole("button", { name: "T-GO" }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(true));
    await act(async () => {
      resolve({ status: "refused", message: "T-DONE" } as GenerateResult);
    });
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("a second press clears the old message", async () => {
    let resolve!: (r: GenerateResult) => void;
    const generate = vi
      .fn<Generate>()
      .mockResolvedValueOnce({ status: "refused", message: "T-FIRST" } as GenerateResult)
      .mockImplementationOnce(() => new Promise<GenerateResult>((r) => { resolve = r; }));
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-SCI");
    await press();
    await waitFor(() => expect(screen.getByText("T-FIRST")).toBeTruthy());
    await press();
    expect(screen.queryByText("T-FIRST")).toBeNull();
    await act(async () => {
      resolve({ status: "refused", message: "T-SECOND" } as GenerateResult);
    });
    await waitFor(() => expect(screen.getByText("T-SECOND")).toBeTruthy());
  });

  it.each([
    ["empty text", "", "T-SCI" as const],
    ["whitespace text", "   \n ", "T-SCI" as const],
    ["no role", "T-TOPIC", null],
  ])("%s shows the validation text and calls nothing", async (_n, text, role) => {
    const generate = vi.fn<Generate>();
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill(text, role);
    await press();
    expect(screen.getByText("T-INVALID")).toBeTruthy();
    expect(generate).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("signed_out result saves and navigates to the returned href", async () => {
    const generate = vi.fn<Generate>(
      async () => ({ status: "signed_out", signUpHref: "/T-RETURNED-UP" }) as GenerateResult,
    );
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-BUS");
    await press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/T-RETURNED-UP"));
    expect(readPendingRequest(window.sessionStorage)).toEqual({
      requestText: "T-TOPIC",
      creatorRole: "business",
    });
    expectNoCookieOrLocalStorageWrite();
  });

  it("with a stored entry fills the box, shows the notice and calls nothing", async () => {
    savePendingRequest(window.sessionStorage, { requestText: "T-KEPT", creatorRole: "business" });
    const generate = vi.fn<Generate>();
    render(<MeasureBox {...base} signedIn generate={generate} />);
    await waitFor(() => expect(screen.getByText("T-RESTORED")).toBeTruthy());
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("T-KEPT");
    expect(screen.getByRole("radio", { name: "T-BUS" }).getAttribute("aria-checked")).toBe("true");
    expect(generate).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expectNoCookieOrLocalStorageWrite();
  });
});

describe("MeasureBox signed out", () => {
  it("saves to sessionStorage, calls no generate and navigates to the role's href", async () => {
    const generate = vi.fn<Generate>();
    render(<MeasureBox {...base} signedIn={false} generate={generate} />);
    fill("T-TOPIC", "T-SCI");
    await press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/T-SCI-UP"));
    expect(generate).not.toHaveBeenCalled();
    expect(readPendingRequest(window.sessionStorage)).toEqual({
      requestText: "T-TOPIC",
      creatorRole: "scientist",
    });
    expectNoCookieOrLocalStorageWrite();
  });

  it("navigates to the business href for the business role", async () => {
    render(<MeasureBox {...base} signedIn={false} generate={vi.fn<Generate>()} />);
    fill("T-TOPIC", "T-BUS");
    await press();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/T-BUS-UP"));
  });

  it("with a stored entry leaves the box empty", async () => {
    savePendingRequest(window.sessionStorage, { requestText: "T-KEPT", creatorRole: "business" });
    render(<MeasureBox {...base} signedIn={false} generate={vi.fn<Generate>()} />);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("T-RESTORED")).toBeNull();
    expect(screen.getByRole("radio", { name: "T-BUS" }).getAttribute("aria-checked")).toBe("false");
  });
});

describe("MeasureBox message link (16.10, 16.14)", () => {
  it("has no aria-describedby without a message", () => {
    render(<MeasureBox {...base} signedIn generate={vi.fn<Generate>()} />);
    expect(screen.getByRole("textbox").hasAttribute("aria-describedby")).toBe(false);
  });

  it("links the validation text to the topic field", async () => {
    render(<MeasureBox {...base} signedIn generate={vi.fn<Generate>()} />);
    fill("", "T-SCI");
    await press();
    const message = screen.getByText("T-INVALID");
    expect(message.id).not.toBe("");
    expect(screen.getByRole("textbox").getAttribute("aria-describedby")).toBe(message.id);
  });

  it("links a refusal to the topic field and drops the link on the next press", async () => {
    const generate = vi
      .fn<Generate>()
      .mockResolvedValueOnce({ status: "refused", message: "T-REFUSED" } as GenerateResult)
      .mockImplementationOnce(() => new Promise<GenerateResult>(() => { }));
    render(<MeasureBox {...base} signedIn generate={generate} />);
    fill("T-TOPIC", "T-SCI");
    await press();
    const message = await screen.findByText("T-REFUSED");
    expect(screen.getByRole("textbox").getAttribute("aria-describedby")).toBe(message.id);
    await press();
    expect(screen.getByRole("textbox").hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("sign-up return path", () => {
  it("signInHref carries next=%2F and resolveReturnPath('/') is '/'", () => {
    expect(signInHref("/")).toContain("next=%2F");
    expect(signUpHref("/", "scientist")).toContain("next=%2F");
    expect(resolveReturnPath("/")).toBe("/");
  });
});
