// @vitest-environment jsdom
// report-and-review task 11.1. FR-REV-03, FR-REV-06, FR-REV-08, FR-REV-09, FR-REV-14, FR-REV-26.
// All texts and ids are TEST ONLY.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DimensionWarning } from "@/components/molecules/DimensionWarning";
import type { ItemEditRowLabels, ReviewAction } from "@/components/molecules/ItemEditRow";
import { RenameScaleForm } from "@/components/molecules/RenameScaleForm";
import type { ReviewErrorCode } from "@/lib/review/state";
import { ReviewItems } from "../ReviewItems";

afterEach(() => cleanup());

const LABELS: ItemEditRowLabels = {
  ai: "T-AI",
  edited: "T-EDITED",
  added: "T-ADDED",
  edit: "T-EDIT",
  save: "T-SAVE",
  cancel: "T-CANCEL",
  delete: "T-DELETE",
  deleteConfirm: "T-SURE",
  textField: "T-TEXT",
};

const ERROR_TEXTS = Object.fromEntries(
  [
    "save_error",
    "save_conflict",
    "edit_empty",
    "edit_too_long",
    "edit_unknown_item",
    "rename_empty",
    "rename_too_long",
    "publish_empty",
    "publish_dimension_empty",
    "publish_run_not_succeeded",
    "publish_not_confirmed",
    "reserve_unknown",
    "reserve_duplicate",
    "reserve_dimension_missing",
  ].map((code) => [code, `T-ERR-${code}`]),
) as Record<ReviewErrorCode, string>;

const ITEMS = [
  { id: "it-1", text: "TEST ONLY <b>bold</b> one", dimension: "Alpha", reverse_keyed: false },
  { id: "it-2", text: "TEST ONLY two", dimension: "Beta", reverse_keyed: false },
];

function setup(over: { edit?: ReviewAction; del?: ReviewAction; minimum?: number } = {}) {
  const edit = vi.fn<ReviewAction>(over.edit ?? (async () => ({ status: "ok" })));
  const del = vi.fn<ReviewAction>(over.del ?? (async () => ({ status: "ok" })));
  const view = render(
    <ReviewItems
      scaleId="T-SCALE"
      updatedAt="T-TOKEN"
      items={ITEMS}
      dimensions={["Alpha", "Beta"]}
      minimum={over.minimum ?? 1}
      warningTemplate="T-WARN {dimension} {count} {minimum}"
      editedItemIds={["it-2"]}
      addedItemIds={[]}
      maxItemChars={50}
      labels={LABELS}
      errorTexts={ERROR_TEXTS}
      editAction={edit}
      deleteAction={del}
    />,
  );
  return { edit, del, view };
}

describe("ReviewItems", () => {
  it("renders item text as text, not markup", () => {
    const { view } = setup();
    expect(view.container.querySelector("b")).toBeNull();
    expect(screen.getByText("TEST ONLY <b>bold</b> one")).toBeTruthy();
  });

  it("shows the edited chip only on an edited item", () => {
    setup();
    expect(screen.getAllByText("T-EDITED")).toHaveLength(1);
    expect(screen.getAllByText("T-AI")).toHaveLength(2);
  });

  it("edit shows the form; save calls the action with the token and the text", async () => {
    const { edit } = setup();
    fireEvent.click(screen.getAllByRole("button", { name: "T-EDIT" })[0]);
    const field = screen.getByLabelText("T-TEXT") as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "TEST ONLY new" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-SAVE" }));
    });
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
    const form = edit.mock.calls[0][1];
    expect(form.get("updated_at")).toBe("T-TOKEN");
    expect(form.get("scale_id")).toBe("T-SCALE");
    expect(form.get("item_id")).toBe("it-1");
    expect(form.get("text")).toBe("TEST ONLY new");
    await waitFor(() => expect(screen.queryByLabelText("T-TEXT")).toBeNull());
  });

  it("an error code shows its mapped text", async () => {
    setup({ edit: async () => ({ status: "error", code: "save_conflict" }) });
    fireEvent.click(screen.getAllByRole("button", { name: "T-EDIT" })[0]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-SAVE" }));
    });
    await waitFor(() => expect(screen.getByText("T-ERR-save_conflict")).toBeTruthy());
  });

  it("cancel restores the row", () => {
    setup();
    fireEvent.click(screen.getAllByRole("button", { name: "T-EDIT" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "T-CANCEL" }));
    expect(screen.queryByLabelText("T-TEXT")).toBeNull();
    expect(screen.getAllByRole("button", { name: "T-EDIT" })).toHaveLength(2);
  });

  it("delete needs the confirm click", async () => {
    const { del } = setup();
    fireEvent.click(screen.getAllByRole("button", { name: "T-DELETE" })[0]);
    expect(del).not.toHaveBeenCalled();
    expect(screen.getByText("T-SURE")).toBeTruthy();
    await act(async () => {
      const confirmForm = screen.getByText("T-SURE").closest("form") as HTMLElement;
      fireEvent.click(within(confirmForm).getByRole("button", { name: "T-DELETE" }));
    });
    await waitFor(() => expect(del).toHaveBeenCalledTimes(1));
  });

  it("shows the minimum warning with count and minimum in mono numbers", () => {
    const { view } = setup({ minimum: 2 });
    const warnings = view.container.querySelectorAll('[data-slot="dimension-warning"]');
    expect(warnings).toHaveLength(2);
    const numbers = within(warnings[0] as HTMLElement)
      .getAllByText(/^\d+$/)
      .map((n) => n.getAttribute("data-slot"));
    expect(numbers).toEqual(["mono-number", "mono-number"]);
  });

  it("shows no warning at or above the minimum", () => {
    const { view } = setup({ minimum: 1 });
    expect(view.container.querySelector('[data-slot="dimension-warning"]')).toBeNull();
  });
});

describe("DimensionWarning", () => {
  it("renders the dimension name as text with both numbers through MonoNumber", () => {
    const { container } = render(
      <DimensionWarning dimension="__proto__" count={1} minimum={3} template="T {dimension}: {count}/{minimum}" />,
    );
    expect(container.textContent).toBe("T __proto__: 1/3");
    expect(container.querySelectorAll('[data-slot="mono-number"]')).toHaveLength(2);
  });
});

describe("RenameScaleForm", () => {
  it("submits the token and the name; shows a mapped error", async () => {
    const action = vi.fn<ReviewAction>(async () => ({ status: "error", code: "rename_empty" }));
    render(
      <RenameScaleForm
        scaleId="T-SCALE"
        updatedAt="T-TOKEN"
        name="TEST ONLY name"
        maxNameChars={40}
        fieldLabel="T-NAME"
        saveLabel="T-RENAME"
        errorTexts={ERROR_TEXTS}
        action={action}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "T-RENAME" }));
    });
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const form = action.mock.calls[0][1];
    expect(form.get("name")).toBe("TEST ONLY name");
    expect(form.get("updated_at")).toBe("T-TOKEN");
    await waitFor(() => expect(screen.getByText("T-ERR-rename_empty")).toBeTruthy());
  });
});
