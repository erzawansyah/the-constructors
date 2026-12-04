// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../AuthForm";
import { ConsentScreen } from "../ConsentScreen";
import { ItemRunner, type SubmitOutcome } from "../ItemRunner";
import { MeasureBox } from "../MeasureBox";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// All sample texts below are TEST ONLY; real text comes from copy-text.yaml.
afterEach(cleanup);

beforeAll(() => {
  // Radix form controls observe their size; jsdom has no ResizeObserver.
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() { }
      unobserve() { }
      disconnect() { }
    };
  }
});

describe("ConsentScreen (Requirements 7.6, 7.7)", () => {
  const props = {
    title: "T-TITLE",
    intro: "T-INTRO",
    body: "T-BODY",
    agreeLabel: "T-AGREE",
    declineLabel: "T-DECLINE",
    declineClosing: "T-CLOSING",
    catalogLink: { href: "/", label: "T-CATALOG" },
  };

  it("decline shows the closing text and calls no callback", () => {
    const onAgree = vi.fn();
    render(<ConsentScreen {...props} onAgree={onAgree} />);
    fireEvent.click(screen.getByRole("button", { name: "T-DECLINE" }));
    expect(screen.getByText("T-CLOSING")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(onAgree).not.toHaveBeenCalled();
  });

  it("decline offers one link to the catalog, so the page is no dead end", () => {
    render(<ConsentScreen {...props} onAgree={vi.fn()} />);
    expect(screen.queryByRole("link", { name: "T-CATALOG" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "T-DECLINE" }));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toBe("T-CATALOG");
    expect(links[0].getAttribute("href")).toBe("/");
    expect(screen.getByRole("status").textContent).toBe("T-CLOSING");
  });

  it("agree calls onAgree once", () => {
    const onAgree = vi.fn();
    render(<ConsentScreen {...props} onAgree={onAgree} />);
    fireEvent.click(screen.getByRole("button", { name: "T-AGREE" }));
    expect(onAgree).toHaveBeenCalledTimes(1);
  });
});

describe("MeasureBox (run-screen Requirements 1.6, 2.1)", () => {
  const base = {
    heading: "T-HEAD",
    roleLabels: { scientist: "T-SCI", business: "T-BUS" },
    generateLabel: "T-GO",
    validationMessage: "T-INVALID",
    restoredNotice: "T-RESTORED",
    signedIn: true,
    signUpHrefs: { scientist: "/T-SCI-UP", business: "/T-BUS-UP" },
  };

  it("shows the validation message and does not call generate for empty text or no role", async () => {
    const generate = vi.fn();
    render(<MeasureBox {...base} generate={generate} />);
    fireEvent.click(screen.getByRole("button", { name: "T-GO" }));
    await waitFor(() => expect(screen.getByText("T-INVALID")).toBeTruthy());
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "T-TOPIC" } });
    fireEvent.click(screen.getByRole("button", { name: "T-GO" }));
    expect(screen.getByText("T-INVALID")).toBeTruthy();
    expect(generate).not.toHaveBeenCalled();
  });

  it("calls generate with text and role when valid", async () => {
    const generate = vi.fn(async () => ({ status: "refused" as const, message: "T-REFUSED" }));
    render(<MeasureBox {...base} generate={generate} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "T-TOPIC" } });
    fireEvent.click(screen.getByRole("radio", { name: "T-BUS" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-GO" }));
    });
    await waitFor(() => expect(generate).toHaveBeenCalledWith("T-TOPIC", "business"));
    await waitFor(() => expect(screen.getByText("T-REFUSED")).toBeTruthy());
    expect(screen.queryByText("T-INVALID")).toBeNull();
  });
});

describe("AuthForm (Requirements 6.5, 6.10)", () => {
  const labels = {
    email: "T-EMAIL",
    password: "T-PASS",
    submit: "T-SUBMIT",
    roleLabels: { scientist: "T-SCI", business: "T-BUS" },
  };

  it("shows the error text returned by the action", async () => {
    const action = vi.fn(async () => ({ error: "T-AUTH-ERROR" }));
    const { container } = render(<AuthForm mode="sign-in" labels={labels} action={action} />);
    await act(async () => {
      fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    });
    await waitFor(() => expect(screen.getByText("T-AUTH-ERROR")).toBeTruthy());
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("shows the role choice only in sign-up mode", () => {
    render(<AuthForm mode="sign-up" labels={labels} action={async () => ({ error: null })} />);
    expect(screen.getByRole("radio", { name: "T-SCI" })).toBeTruthy();
    cleanup();
    render(<AuthForm mode="sign-in" labels={labels} action={async () => ({ error: null })} />);
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("ItemRunner (Requirements 8.4, 8.6, 8.10)", () => {
  const options = [
    { value: 1, label: "T-OPT-1" },
    { value: 2, label: "T-OPT-2" },
  ];
  const baseProps = {
    responseFormat: { options },
    progressTemplate: "{current} of {total}",
    backLabel: "T-BACK",
    nextLabel: "T-NEXT",
    submitLabel: "T-DONE",
    unavailableText: "T-UNAVAILABLE",
    errorText: "T-SUBMIT-ERROR",
  };
  const items = [
    { id: "a", text: "T-ITEM-A" },
    { id: "b", text: "T-ITEM-B" },
  ];

  function choose(label: string) {
    fireEvent.click(screen.getByRole("radio", { name: label }));
  }

  it("disables Next until an option is selected", () => {
    render(<ItemRunner {...baseProps} items={items} submitAction={vi.fn()} />);
    const next = screen.getByRole("button", { name: "T-NEXT" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    choose("T-OPT-2");
    expect(next.disabled).toBe(false);
  });

  it("shows the item text in the display face, the progress bar in the accent mark and Next on the right", () => {
    const { container } = render(<ItemRunner {...baseProps} items={items} submitAction={vi.fn()} />);
    const text = container.querySelector('[data-slot="item-text"]')!;
    expect(text.textContent).toBe("T-ITEM-A");
    expect(text.className).toContain("font-display");
    expect(text.className).toContain("text-[1.5rem]");
    expect(container.querySelector('[data-slot="progress-bar"]')!.className).toContain(
      "[&_[data-slot=progress-indicator]]:bg-accent-mark",
    );
    expect(screen.getByRole("button", { name: "T-NEXT" }).className).toContain("ml-auto");
    // One item per screen, the group is still labelled by the item text and the progress text stays.
    expect(screen.queryByText("T-ITEM-B")).toBeNull();
    expect(screen.getByRole("radiogroup").getAttribute("aria-labelledby")).toBe(text.id);
    expect(container.textContent).toContain("1 of 2");
  });

  it("selects an option when its tile text is clicked", () => {
    render(<ItemRunner {...baseProps} items={items} submitAction={vi.fn()} />);
    fireEvent.click(screen.getByText("T-OPT-2"));
    expect(screen.getByRole("radio", { name: "T-OPT-2" }).getAttribute("aria-checked")).toBe("true");
  });

  it("Back restores the earlier answer", () => {
    render(<ItemRunner {...baseProps} items={items} submitAction={vi.fn()} />);
    choose("T-OPT-2");
    fireEvent.click(screen.getByRole("button", { name: "T-NEXT" }));
    expect(screen.getByText("T-ITEM-B")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "T-BACK" })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "T-BACK" }));
    expect(screen.getByText("T-ITEM-A")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "T-OPT-2" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "T-OPT-1" }).getAttribute("aria-checked")).toBe("false");
  });

  it("keeps answers and shows the error text after an invalid submission", async () => {
    const submitAction = vi.fn(async (): Promise<SubmitOutcome> => ({ status: "invalid" }));
    render(<ItemRunner {...baseProps} items={items} submitAction={submitAction} />);
    choose("T-OPT-1");
    fireEvent.click(screen.getByRole("button", { name: "T-NEXT" }));
    const submit = screen.getByRole("button", { name: "T-DONE" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    choose("T-OPT-2");
    await act(async () => {
      fireEvent.click(submit);
    });
    await waitFor(() => expect(screen.getByText("T-SUBMIT-ERROR")).toBeTruthy());
    expect(screen.getByText("T-ITEM-B")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "T-OPT-2" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "T-BACK" }));
    expect(screen.getByRole("radio", { name: "T-OPT-1" }).getAttribute("aria-checked")).toBe("true");
    expect(submitAction).toHaveBeenCalledTimes(1);
  });

  it("shows the unavailable text for an unavailable outcome", async () => {
    const submitAction = vi.fn(async (): Promise<SubmitOutcome> => ({ status: "unavailable" }));
    render(<ItemRunner {...baseProps} items={[items[0]]} submitAction={submitAction} />);
    choose("T-OPT-1");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-DONE" }));
    });
    await waitFor(() => expect(screen.getByText("T-UNAVAILABLE")).toBeTruthy());
  });

  it("keeps an item id \"__proto__\" as an own key of the answers object", async () => {
    const submitAction = vi.fn(
      async (_answers: Record<string, number>, _s: number, _e: number): Promise<SubmitOutcome> => ({
        status: "ok",
        result: "T-RESULT",
      }),
    );
    const protoItems = [
      { id: "__proto__", text: "T-ITEM-PROTO" },
      { id: "b", text: "T-ITEM-B" },
    ];
    render(<ItemRunner {...baseProps} items={protoItems} submitAction={submitAction} />);
    choose("T-OPT-2");
    fireEvent.click(screen.getByRole("button", { name: "T-NEXT" }));
    choose("T-OPT-1");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-DONE" }));
    });
    await waitFor(() => expect(screen.getByText("T-RESULT")).toBeTruthy());
    const answers = submitAction.mock.calls[0][0];
    expect(Object.hasOwn(answers, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(answers, "__proto__")?.value).toBe(2);
    expect(Object.getOwnPropertyDescriptor(answers, "b")?.value).toBe(1);
    expect(Object.keys(answers)).toEqual(["__proto__", "b"]);
  });
});
