import { DashboardList, type DashboardScale } from "@/components/organisms/DashboardList";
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

    return (
      <PageShell header={<SignOutHeader label={signOutLabel} />}>
        <DashboardList
          scales={scales}
          statusLabels={labels}
          emptyText={emptyText}
          rungLabels={rungLabels}
          badgeTemplate={badgeTemplate}
        />
      </PageShell>
    );
  });
}
