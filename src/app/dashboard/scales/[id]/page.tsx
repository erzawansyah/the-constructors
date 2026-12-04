import { headers } from "next/headers";
import { createShareLink } from "@/app/actions/share-links";
import { ScaleDetail } from "@/components/organisms/ScaleDetail";
import { ShareLinkManager, type ShareLinkItem } from "@/components/organisms/ShareLinkManager";
import { PageShell } from "@/components/templates/PageShell";
import { assertValidityTier } from "@/components/molecules/validity-tier";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";
import { classifyEdits, readScaleEdits, type EditsClient } from "@/lib/review/edited";
import { createClient } from "@/lib/supabase/server";
import { DraftReview } from "./DraftReview";
import { rungLabelsByTier, statusLabels } from "../../_lib/copy-maps";
import { SignOutHeader } from "../../_lib/sign-out-header";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`Scale ${what} is not a string.`);
  return value;
}

/** Origin of the current request, from the proxy-forwarded headers. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host === null) throw new Error("The request has no host header; cannot build share URLs.");
  const forwarded = h.get("x-forwarded-proto");
  // Without a forwarded protocol the request reached Next.js directly (local development).
  const proto = forwarded === null ? "http" : forwarded.split(",")[0].trim();
  return `${proto}://${host}`;
}

export default async function ScaleDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return withConfigErrorSurfaced(async () => {
    const signOutLabel = copy("auth.sign_out_button");
    const header = <SignOutHeader label={signOutLabel} />;
    const notFound = (
      <PageShell header={header}>
        <p data-slot="dashboard-not-found">{copy("dashboard.not_found")}</p>
      </PageShell>
    );
    if (!UUID.test(id)) return notFound;

    // Session_Client: RLS returns only the signed-in Creator's own scale.
    const supabase = await createClient();
    const { data: row, error } = await supabase
      .from("scales")
      .select(
        "id, name, construct_name, status, items, dimensions, response_format, data_policy, hide_results, response_count, validity_tier, creator_role, pipeline_run_id, updated_at",
      )
      .eq("id", id)
      .eq("source_type", "app_built")
      .maybeSingle();
    if (error !== null) throw new Error(`Could not load the scale: ${error.message}`);
    if (row === null) return notFound;

    const labels = statusLabels();
    if (!Object.hasOwn(labels, row.status)) {
      throw new Error(`Unknown scale status ${JSON.stringify(row.status)}.`);
    }
    const status = row.status as keyof typeof labels;
    assertValidityTier(row.validity_tier);
    if (row.creator_role !== "scientist" && row.creator_role !== "business") {
      throw new Error("An app-built scale has no creator_role.");
    }
    const editRows = await readScaleEdits(supabase as unknown as EditsClient, row.id);
    // A draft has no data_policy yet: it gets the review page (report-and-review FR-REV-01).
    if (status === "draft") {
      return (
        <PageShell header={header}>
          <DraftReview
            row={{
              id: row.id,
              name: row.name,
              items: row.items,
              dimensions: row.dimensions,
              validityTier: row.validity_tier,
              creatorRole: row.creator_role,
              pipelineRunId: row.pipeline_run_id,
              updatedAt: row.updated_at,
            }}
            edits={editRows}
          />
        </PageShell>
      );
    }
    if (row.data_policy === null) {
      throw new Error("The scale has no data_policy.");
    }
    const { edited, added } = classifyEdits(editRows);
    const dataPolicyLabels: Record<string, string> = Object.fromEntries([
      ["research", copy("scale.data_policy_research")],
      ["private", copy("scale.data_policy_private")],
    ]);
    if (!Object.hasOwn(dataPolicyLabels, row.data_policy)) {
      throw new Error(`Unknown data_policy ${JSON.stringify(row.data_policy)}.`);
    }

    const dimensions = (Array.isArray(row.dimensions) ? row.dimensions : []).map((d) => {
      if (!isRecord(d)) throw new Error("A scale dimension is not an object.");
      return str(d.name, "dimension name");
    });
    const items = (Array.isArray(row.items) ? row.items : []).map((item) => {
      if (!isRecord(item)) throw new Error("A scale item is not an object.");
      return {
        id: str(item.id, "item id"),
        text: str(item.text, "item text"),
        dimension: str(item.dimension, "item dimension"),
      };
    });
    const options =
      isRecord(row.response_format) && Array.isArray(row.response_format.options)
        ? row.response_format.options.map((o: unknown) => {
          if (!isRecord(o) || typeof o.value !== "number") {
            throw new Error("A response option has no numeric value.");
          }
          return { value: o.value, label: str(o.label, "option label") };
        })
        : [];

    // Share links of this scale, `share` purpose only, through RLS.
    const { data: linkRows, error: linkError } = await supabase
      .from("share_links")
      .select("token, active, use_count, expires_at, max_uses")
      .eq("scale_id", row.id)
      .eq("purpose", "share")
      .order("created_at", { ascending: false });
    if (linkError !== null) throw new Error(`Could not load share links: ${linkError.message}`);
    const origin = await requestOrigin();
    const links: ShareLinkItem[] = linkRows.map((l) => ({
      url: `${origin}/s/${encodeURIComponent(l.token)}`,
      active: l.active,
      useCount: l.use_count,
      expiresAt: l.expires_at,
      maxUses: l.max_uses,
    }));

    return (
      <PageShell header={header}>
        <div className="flex min-w-0 flex-col gap-8">
          <ScaleDetail
            scale={{
              name: row.name,
              constructName: row.construct_name,
              dimensions,
              items,
              responseFormat: { options },
              status,
              statusLabel: labels[status],
              dataPolicy: row.data_policy,
              hideResults: row.hide_results,
              responseCount: row.response_count,
              validityTier: row.validity_tier,
              creatorRole: row.creator_role,
            }}
            ladderLabels={{
              rungLabels: rungLabelsByTier(),
              humanGate: copy("validity_ladder.human_gate"),
            }}
            disclaimer={copy("screening_draft_disclaimer")}
            labels={{
              dimensionsHeading: copy("scale.dimensions_heading"),
              itemsHeading: copy("scale.items_heading"),
              responseCountLabel: copy("scale.response_count_label"),
              dataPolicy: dataPolicyLabels[row.data_policy as string],
              results: row.hide_results ? copy("scale.results_hidden") : copy("scale.results_shown"),
            }}
            businessDisclaimer={
              row.creator_role === "business" ? copy("business_disclaimer") : undefined
            }
            editedItemIds={edited}
            addedItemIds={added}
            editedLabel={copy("review.edited_label")}
            addedLabel={copy("review.added_label")}
          />
          <ShareLinkManager
            scaleId={row.id}
            published={status === "published"}
            links={links}
            createAction={createShareLink}
            needsPublishedText={copy("share.needs_published")}
            createLabel={copy("share.create_button")}
            errorText={copy("share.create_error")}
            rowLabels={{
              active: copy("share.label_active"),
              inactive: copy("share.label_inactive"),
              useCount: copy("share.label_use_count"),
              expiresAt: copy("share.label_expires"),
              maxUses: copy("share.label_max_uses"),
              notSet: copy("share.label_not_set"),
            }}
          />
        </div>
      </PageShell>
    );
  });
}
