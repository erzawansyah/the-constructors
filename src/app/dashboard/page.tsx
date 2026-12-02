import Link from "next/link";
import { DashboardList, type DashboardScale } from "@/components/organisms/DashboardList";
import { RunList, type RunListItem } from "@/components/organisms/RunList";
import { formatRunDate } from "@/lib/run-screen/run-date";
import {
  orderRunList,
  RUN_STATUS_TONE,
  RUN_STATUSES,
  type RunListRow,
} from "@/lib/run-screen/view";
import type { RunStatus } from "@/pipeline/state-machine";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { copy } from "@/lib/copy/copy";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { createClient } from "@/lib/supabase/server";
import { rungLabelsByString, statusLabels } from "./_lib/copy-maps";
import { SignOutHeader } from "./_lib/sign-out-header";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  return withConfigErrorSurfaced(async () => {
    const labels = statusLabels();
    const emptyText = copy("dashboard.empty");
    const rungLabels = rungLabelsByString();
    const badgeTemplate = get("copy", "badge.rung_template");
    const signOutLabel = copy("auth.sign_out_button");
    const newRunLabel = copy("nav.new_run_link");

    // Session_Client: RLS limits the rows to the signed-in Creator's own scales.
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("scales")
      .select("id, name, status, validity_tier")
      .eq("source_type", "app_built")
      .order("created_at", { ascending: false });
    if (error !== null) {
      throw new Error(`Could not load scales: ${error.message}`);
    }

    const scales: DashboardScale[] = data.map((row) => {
      if (!Object.hasOwn(labels, row.status)) {
        throw new Error(`Unknown scale status ${JSON.stringify(row.status)}.`);
      }
      return {
        id: row.id,
        name: row.name,
        status: row.status as DashboardScale["status"],
        validityTier: row.validity_tier,
      };
    });

    const runsRes = await supabase
      .from("pipeline_runs")
      .select("id, status, request_text, created_at");
    if (runsRes.error !== null) {
      throw new Error(`Could not load runs: ${runsRes.error.message}`);
    }
    const runStatusLabels: Record<RunStatus, string> = {
      queued: copy("pipeline_run.status_queued"),
      running: copy("pipeline_run.status_running"),
      awaiting_input: copy("pipeline_run.status_awaiting_input"),
      succeeded: copy("pipeline_run.status_succeeded"),
      failed: copy("pipeline_run.status_failed"),
      cancelled: copy("pipeline_run.status_cancelled"),
    };
    const runRows: RunListRow[] = runsRes.data.map((row) => {
      if (!(RUN_STATUSES as readonly string[]).includes(row.status)) {
        throw new Error(`Unknown run status ${JSON.stringify(row.status)}.`);
      }
      return {
        id: row.id,
        status: row.status as RunStatus,
        requestText: row.request_text,
        createdAt: row.created_at,
      };
    });
    const runs: RunListItem[] = orderRunList(runRows).map((row) => ({
      id: row.id,
      requestText: row.requestText,
      statusLabel: runStatusLabels[row.status],
      tone: RUN_STATUS_TONE[row.status],
      createdLine: copy("dashboard.run_created_template", {
        date: formatRunDate(row.createdAt),
      }),
    }));

    return (
      <PageShell
        header={
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <Link href="/" className="text-sm font-medium underline-offset-4 hover:underline">
              {newRunLabel}
            </Link>
            <SignOutHeader label={signOutLabel} />
          </div>
        }
      >
        <div className="flex min-w-0 flex-col gap-8">
          <RunList
            heading={copy("dashboard.runs_heading")}
            emptyText={copy("dashboard.runs_empty")}
            runs={runs}
          />
          <section className="flex min-w-0 flex-col gap-3">
            <h2 className="text-lg font-semibold">{copy("dashboard.scales_heading")}</h2>
            <DashboardList
              scales={scales}
              statusLabels={labels}
              emptyText={emptyText}
              rungLabels={rungLabels}
              badgeTemplate={badgeTemplate}
            />
          </section>
        </div>
      </PageShell>
    );
  });
}
