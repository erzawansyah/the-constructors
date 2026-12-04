"use server";

/**
 * Review actions (report-and-review task 10.1, FR-REV-06 to FR-REV-12,
 * FR-REV-19, FR-REV-20, FR-REV-26). Every action runs through the Session_Client,
 * so RLS limits it to the Creator's own scales. A refusal returns a machine code;
 * a database message is logged on the server and never returned.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { get } from "@/lib/config";
import { removeItem, replaceItemText, type ScaleItem } from "@/lib/review/items";
import { checkPublishable, dataPolicyFor, hideResultsFor } from "@/lib/review/publish";
import type { ReviewActionState, ReviewErrorCode } from "@/lib/review/state";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The part of a supabase-js query builder the actions use. */
interface Q extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  eq(column: string, value: string): Q;
  select(columns: string): Q;
}
interface ReviewClient {
  from(table: string): { select(columns: string): Q; update(patch: Record<string, unknown>): Q };
}

const itemSchema = z.looseObject({
  id: z.string(),
  text: z.string(),
  dimension: z.string(),
  reverse_keyed: z.boolean(),
});
const dimensionSchema = z.looseObject({ name: z.string() });
const scaleRowSchema = z.object({
  id: z.string(),
  status: z.string(),
  items: z.array(itemSchema),
  dimensions: z.array(dimensionSchema),
  creator_role: z.enum(["scientist", "business"]),
  pipeline_run_id: z.string().nullable(),
  updated_at: z.string(),
});
type ScaleRow = z.infer<typeof scaleRowSchema>;

/** The columns an action may write. Anything else is dropped before the update. */
const PATCH_KEYS = ["name", "items", "data_policy", "hide_results", "status"] as const;
type Patch = Partial<Record<(typeof PATCH_KEYS)[number], unknown>>;

function closedPatch(patch: Patch): Record<string, unknown> {
  return Object.fromEntries(
    PATCH_KEYS.filter((key) => Object.hasOwn(patch, key)).map((key) => [key, patch[key]]),
  );
}

type Plan = { patch: Patch } | { code: ReviewErrorCode };

const fail = (code: ReviewErrorCode): ReviewActionState => ({ status: "error", code });

function logServer(what: string, message: string): void {
  console.error(`scale-review: ${what}: ${message}`);
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** The shared flow: validate ids, read the draft, plan, update with the token. */
async function withDraftScale(
  formData: FormData,
  plan: (row: ScaleRow, client: ReviewClient) => Promise<Plan> | Plan,
): Promise<ReviewActionState> {
  const scaleId = text(formData, "scale_id");
  const token = text(formData, "updated_at");
  if (!UUID.test(scaleId) || token === "") return fail("save_error");

  const client = (await createClient()) as unknown as ReviewClient;
  const read = await client
    .from("scales")
    .select("id,status,items,dimensions,creator_role,pipeline_run_id,updated_at")
    .eq("id", scaleId);
  if (read.error !== null) {
    logServer("read scale", read.error.message);
    return fail("save_error");
  }
  const rows = Array.isArray(read.data) ? read.data : [];
  const parsed = scaleRowSchema.safeParse(rows[0]);
  if (!parsed.success || parsed.data.status !== "draft") return fail("save_error");
  const row = parsed.data;

  const planned = await plan(row, client);
  if ("code" in planned) return fail(planned.code);

  const write = await client
    .from("scales")
    .update(closedPatch(planned.patch))
    .eq("id", scaleId)
    .eq("status", "draft")
    .eq("updated_at", token)
    .select("id");
  if (write.error !== null) {
    logServer("update scale", write.error.message);
    return fail("save_error");
  }
  if (!Array.isArray(write.data) || write.data.length === 0) return fail("save_conflict");

  revalidatePath(`/dashboard/scales/${scaleId}`);
  return { status: "ok" };
}

const asItems = (row: ScaleRow): ScaleItem[] => row.items as ScaleItem[];
const codePoints = (value: string): number => Array.from(value).length;

export async function editItemText(
  _previous: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const itemId = text(formData, "item_id");
  const newText = text(formData, "text").trim();
  if (newText === "") return fail("edit_empty");
  const max = get("runtime", "review.max_item_chars");
  if (codePoints(newText) > max) return fail("edit_too_long");
  return withDraftScale(formData, (row) => {
    try {
      return { patch: { items: replaceItemText(asItems(row), itemId, newText) } };
    } catch (error) {
      if (error instanceof RangeError) return { code: "edit_unknown_item" };
      throw error;
    }
  });
}

export async function deleteItem(
  _previous: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const itemId = text(formData, "item_id");
  return withDraftScale(formData, (row) => {
    try {
      return { patch: { items: removeItem(asItems(row), itemId) } };
    } catch (error) {
      if (error instanceof RangeError) return { code: "edit_unknown_item" };
      throw error;
    }
  });
}

export async function renameScale(
  _previous: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const name = text(formData, "name").trim();
  if (name === "") return fail("rename_empty");
  const max = get("runtime", "review.max_name_chars");
  if (codePoints(name) > max) return fail("rename_too_long");
  return withDraftScale(formData, () => ({ patch: { name } }));
}

export async function publishScale(
  _previous: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  if (text(formData, "confirm") !== "yes") return fail("publish_not_confirmed");
  return withDraftScale(formData, async (row, client) => {
    // The run must have succeeded; a draft without a run cannot be published here.
    if (row.pipeline_run_id === null) return { code: "publish_run_not_succeeded" };
    const run = await client.from("pipeline_runs").select("status").eq("id", row.pipeline_run_id);
    const status = Array.isArray(run.data)
      ? (run.data[0] as { status?: string } | undefined)?.status
      : undefined;
    if (run.error !== null || status !== "succeeded") return { code: "publish_run_not_succeeded" };

    const refusal = checkPublishable({
      items: asItems(row),
      dimensions: row.dimensions.map((d) => d.name),
    });
    if (refusal !== null) return { code: refusal };

    // The policy comes from the stored role, never from the form.
    return {
      patch: {
        data_policy: dataPolicyFor(row.creator_role),
        hide_results: hideResultsFor(row.creator_role, formData.get("hide_results")),
        status: "published",
      },
    };
  });
}
