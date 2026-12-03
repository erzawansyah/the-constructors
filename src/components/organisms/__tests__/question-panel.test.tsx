// @vitest-environment jsdom
// Feature: run-screen, QuestionPanel unit tests.
// Requirements 7.2-7.8, 7.10, 15.3. Every text below is TEST ONLY.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AnswerResult } from "@/app/actions/pipeline-run";
import { QuestionPanel } from "../QuestionPanel";

const LIMIT = 40; // TEST ONLY
const labels = {
  questionHeading: "T-HEADING",
  answerOptionsLabel: "T-OPTIONS",
  answerTextLabel: "T-TEXT",
  answerSubmit: "T-SUBMIT",
  answerEmpty: "T-EMPTY",
};

type Action = (interruptId: string, answer: unknown) => Promise<AnswerResult>;

function setup(
  action: Action,
  over: { options?: string[] | null; question?: string } = {},
  onAnswered: (id: string) => void = () => { },
) {
  const options = over.options === undefined ? null : over.options;
  return render(
    <QuestionPanel
      {...labels}
      stageName="T-STAGE"
      question={over.question ?? "T-QUESTION"}
      options={options}
      interruptId="t-int"
      maxAnswerChars={LIMIT}
      answerAction={action}
      onAnswered={onAnswered}
    />,
  );
}

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class {
      observe() { }
      unobserve() { }
      disconnect() { }
    };
  }
});

afterEach(cleanup);

describe("QuestionPanel", () => {
  it("shows the question in the serif face as literal text", () => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "answered" });
    const { container } = setup(action, { question: "<b>TEST ONLY</b>" });
    const p = [...container.querySelectorAll("p")].find((el) =>
      el.className.includes("font-serif"),
    );
    expect(p?.textContent).toBe("<b>TEST ONLY</b>");
    expect(p?.querySelector("b")).toBeNull();
  });

  it("option form sends the chosen option string", async () => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "answered" });
    setup(action, { options: ["T-A", "T-B"] });
    fireEvent.click(screen.getByRole("radio", { name: "T-B" }));
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith("t-int", "T-B");
  });

  it("free-text form sends the typed string", async () => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "answered" });
    setup(action);
    fireEvent.change(screen.getByLabelText("T-TEXT"), { target: { value: " T-typed " } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith("t-int", " T-typed ");
  });

  it("answered calls onAnswered, shows no sent text and disables the form", async () => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "answered" });
    const onAnswered = vi.fn();
    setup(action, {}, onAnswered);
    const input = screen.getByLabelText("T-TEXT") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "T-x" } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await waitFor(() => expect(onAnswered).toHaveBeenCalledWith("t-int"));
    expect(screen.queryByRole("status")).toBeNull();
    expect(input.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "T-SUBMIT" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("answered disables the option group", async () => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "answered" });
    setup(action, { options: ["T-A"] });
    fireEvent.click(screen.getByRole("radio", { name: "T-A" }));
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await waitFor(() =>
      expect((screen.getByRole("radio", { name: "T-A" }) as HTMLButtonElement).disabled).toBe(true),
    );
    expect((screen.getByRole("radio", { name: "T-A" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    "TEST ONLY invalid option",
    "TEST ONLY not awaiting",
    "TEST ONLY answer error",
  ])("refusal %s shows and keeps the input", async (message) => {
    const action = vi.fn<Action>().mockResolvedValue({ status: "refused", message });
    setup(action);
    const input = screen.getByLabelText("T-TEXT") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "T-keep" } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(input.value).toBe("T-keep");
    // The pending transition clears after the message renders; wait for it.
    await waitFor(() => expect(input.disabled).toBe(false));
  });

  it("a refusal keeps the chosen option selected", async () => {
    const action = vi
      .fn<Action>()
      .mockResolvedValue({ status: "refused", message: "TEST ONLY refused" });
    setup(action, { options: ["T-A", "T-B"] });
    fireEvent.click(screen.getByRole("radio", { name: "T-A" }));
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await screen.findByText("TEST ONLY refused");
    expect(screen.getByRole("radio", { name: "T-A" }).getAttribute("aria-checked")).toBe("true");
  });

  it("empty text shows answerEmpty and makes no call", () => {
    const action = vi.fn<Action>();
    setup(action);
    fireEvent.change(screen.getByLabelText("T-TEXT"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    expect(screen.getByText("T-EMPTY")).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
  });

  it("no choice shows answerEmpty and makes no call", () => {
    const action = vi.fn<Action>();
    setup(action, { options: ["T-A"] });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    expect(screen.getByText("T-EMPTY")).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
  });

  it("is disabled while the action is pending", async () => {
    let resolve!: (r: AnswerResult) => void;
    const action = vi.fn<Action>().mockReturnValue(
      new Promise<AnswerResult>((r) => {
        resolve = r;
      }),
    );
    setup(action);
    const input = screen.getByLabelText("T-TEXT") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "T-x" } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    await waitFor(() => expect(input.disabled).toBe(true));
    expect((screen.getByRole("button", { name: "T-SUBMIT" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      resolve({ status: "refused", message: "TEST ONLY done" });
    });
    await screen.findByText("TEST ONLY done");
    await waitFor(() => expect(input.disabled).toBe(false));
    expect((screen.getByRole("button", { name: "T-SUBMIT" }) as HTMLButtonElement).disabled).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("renders an HTML-like question and option literally", () => {
    const { container } = setup(vi.fn<Action>(), {
      question: "<b>TEST ONLY q</b>",
      options: ["<i>TEST ONLY o</i>"],
    });
    expect(screen.getByText("<b>TEST ONLY q</b>")).toBeTruthy();
    expect(screen.getByText("<i>TEST ONLY o</i>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("i")).toBeNull();
  });
  it("free-text field is a growing textarea with a live n / limit count", () => {
    setup(vi.fn<Action>());
    const field = screen.getByLabelText("T-TEXT");
    expect(field.tagName).toBe("TEXTAREA");
    expect(screen.getByText("0 / 40")).toBeTruthy();
    fireEvent.change(field, { target: { value: "line one\nline two" } });
    expect(screen.getByText("17 / 40")).toBeTruthy();
  });
  it("sets the textarea height from its content", () => {
    setup(vi.fn<Action>());
    const field = screen.getByLabelText("T-TEXT") as HTMLTextAreaElement;
    Object.defineProperty(field, "scrollHeight", { configurable: true, value: 123 });
    fireEvent.change(field, { target: { value: "T-grow\n\n\n\n" } });
    expect(field.style.height).toBe("123px");
  });
  it("marks the textarea invalid and described by the refusal message", async () => {
    const action = vi
      .fn<Action>()
      .mockResolvedValue({ status: "refused", message: "TEST ONLY too long" });
    setup(action);
    const field = screen.getByLabelText("T-TEXT");
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBeNull();
    fireEvent.change(field, { target: { value: "T-x" } });
    fireEvent.click(screen.getByRole("button", { name: "T-SUBMIT" }));
    const message = await screen.findByText("TEST ONLY too long");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(message.id).not.toBe("");
    expect(field.getAttribute("aria-describedby")).toBe(message.id);
  });
  it("shows no count for an option question", () => {
    setup(vi.fn<Action>(), { options: ["T-A"] });
    expect(screen.queryByText(/ \/ 40/)).toBeNull();
  });
});
