import Link from "next/link";
import { generateRun } from "@/app/actions/generate";
import { signUpHref } from "@/lib/auth/auth-links";
import { CatalogSection } from "@/components/organisms/CatalogSection";
import { MeasureBox } from "@/components/organisms/MeasureBox";
import type { CatalogCardProps } from "@/components/molecules/CatalogCard";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { copy } from "@/lib/copy/copy";
import { createClient } from "@/lib/supabase/server";

/** The columns of `catalog_list` this page reads (supabase RPC `catalog_list`). */
type CatalogRow = {
  name: string;
  source_type: "app_built" | "external";
  validity_tier: number | null;
  response_count: number;
  catalog_link_token: string | null;
};

async function loadCatalog(): Promise<
  { ok: true; rows: CatalogRow[] } | { ok: false }
> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("catalog_list");
    if (error !== null) return { ok: false };
    return { ok: true, rows: data as CatalogRow[] };
  } catch {
    return { ok: false };
  }
}

export default async function LandingPage() {
  return withConfigErrorSurfaced(async () => {
    // ConfigError stops the page here, before any card (Requirement 5.10).
    const normsTarget = get("procedure", "feedback_tiers.tier3_min");

    const tierLabels = [
      copy("validity_ladder.draft"),
      copy("validity_ladder.content_screening"),
      copy("validity_ladder.structural_screening"),
      copy("validity_ladder.technical_rehearsal"),
      copy("validity_ladder.human_data"),
      copy("validity_ladder.norms"),
    ];
    const badgeTemplate = get("copy", "badge.rung_template");
    const countTemplate = get("copy", "catalog.response_count_template");
    const externalLabel = copy("catalog.external_label");
    const emptyText = copy("catalog.empty");
    const errorText = copy("catalog.error");

    const restoredNotice = copy("measure.restored_notice");
    const signUpHrefs = {
      scientist: signUpHref("/", "scientist"),
      business: signUpHref("/", "business"),
    };
    const session = await createClient();
    const { data: claimsData } = await session.auth.getClaims();
    const signedIn = Boolean(claimsData?.claims);
    const dashboardLinkLabel = signedIn ? copy("nav.dashboard_link") : "";

    const catalog = await loadCatalog();
    const cards: CatalogCardProps[] = catalog.ok
      ? catalog.rows.map((row) => {
        const base = {
          name: row.name,
          responseCount: row.response_count,
          normsTarget,
          countTemplate,
          linkToken: row.catalog_link_token,
        };
        if (row.source_type === "external") {
          return { ...base, sourceType: "external", externalLabel };
        }
        const tier = row.validity_tier;
        if (tier === null || !Number.isInteger(tier) || tier < 0 || tier > 5) {
          throw new Error(
            `catalog_list returned an app-built scale "${row.name}" with validity_tier ${String(tier)}.`,
          );
        }
        return {
          ...base,
          sourceType: "app_built",
          tier,
          tierLabel: tierLabels[tier],
          badgeTemplate,
        };
      })
      : [];

    return (
      <PageShell
        header={
          signedIn ? (
            <Link href="/dashboard" className="text-sm font-medium underline-offset-4 hover:underline">
              {dashboardLinkLabel}
            </Link>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-8">
          <MeasureBox
            heading={copy("measure.heading")}
            roleLabels={{
              scientist: copy("measure.role_scientist"),
              business: copy("measure.role_business"),
            }}
            generateLabel={copy("measure.generate_button")}
            validationMessage={copy("measure.validation_empty")}
            restoredNotice={restoredNotice}
            signedIn={signedIn}
            signUpHrefs={signUpHrefs}
            generate={generateRun}
          />
          <CatalogSection
            cards={cards}
            emptyText={emptyText}
            error={!catalog.ok}
            errorText={errorText}
          />
        </div>
      </PageShell>
    );
  });
}
