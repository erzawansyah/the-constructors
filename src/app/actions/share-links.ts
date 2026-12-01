"use server";

import { revalidatePath } from "next/cache";
import type { ShareCreateState } from "@/components/organisms/ShareLinkManager";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Creates a `share` link (Requirements 11.1, 11.2, 11.5). Inserts only
 * `scale_id` and `purpose`; the database generates the token. RLS (Session_Client,
 * `authenticated`) limits the insert to the Creator's own published scales.
 * A failure returns `{ status: "error" }`; the organism shows `share.create_error`.
 */
export async function createShareLink(
  _previous: ShareCreateState,
  formData: FormData,
): Promise<ShareCreateState> {
  const scaleId = formData.get("scale_id");
  if (typeof scaleId !== "string" || !UUID.test(scaleId)) {
    return { status: "error" };
  }
  let ok = false;
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("share_links")
      .insert({ scale_id: scaleId, purpose: "share" });
    ok = error === null;
  } catch {
    ok = false;
  }
  if (!ok) return { status: "error" };
  revalidatePath(`/dashboard/scales/${scaleId}`);
  return { status: "ok" };
}
