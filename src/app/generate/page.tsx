import { CenteredCard } from "@/components/templates/CenteredCard";
import { PageShell } from "@/components/templates/PageShell";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";

/** Pipeline_Pending_Page (Requirements 4.3-4.5). Guarded by the proxy. */
export default async function GeneratePage() {
  return withConfigErrorSurfaced(() => (
    <PageShell>
      <CenteredCard>
        <p>{copy("pipeline_pending.body")}</p>
      </CenteredCard>
    </PageShell>
  ));
}
