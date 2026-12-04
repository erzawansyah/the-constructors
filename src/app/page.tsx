import { NavLink } from "@/components/atoms/NavLink";
import { generateRun } from "@/app/actions/generate";
import { signUpHref } from "@/lib/auth/auth-links";
import { CatalogSearch } from "@/components/molecules/CatalogSearch";
import { CommitteeRoster } from "@/components/molecules/CommitteeRoster";
import { CatalogSection } from "@/components/organisms/CatalogSection";
import { MeasureBox } from "@/components/organisms/MeasureBox";
import type { CatalogCardProps } from "@/components/molecules/CatalogCard";
import { PageShell } from "@/components/templates/PageShell";
import { get } from "@/lib/config";
import { withConfigErrorSurfaced } from "@/lib/config/surface-config-error";
import { searchTerm } from "@/lib/catalog/search-term";
import { copy } from "@/lib/copy/copy";
import { createClient } from "@/lib/supabase/server";
import { COMMITTEE_STAGES } from "@/lib/visual/committee-order";

/** The columns of `catalog_list` this page reads (supabase RPC `catalog_list`). */
type CatalogRow = {
  name: string;
  source_type: "app_built" | "external";
  validity_tier: number | null;
  response_count: number;
  catalog_link_token: string | null;
  citation: string | null;
  doi: string | null;
  license_status: "open" | "closed" | "unknown" | null;
};

async function loadCatalog(
  term: string,
): Promise<{ ok: true; rows: CatalogRow[] } | { ok: false }> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("catalog_list", {
      search_term: term === "" ? null : term,
    });
    if (error !== null) return { ok: false };
    return { ok: true, rows: data as CatalogRow[] };
  } catch {
    return { ok: false };
  }
}

export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  return withConfigErrorSurfaced(async () => {
    const maxChars = get("runtime", "ui.catalog_search_max_chars");
    const term = searchTerm(q, maxChars);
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
    const errorText = copy("catalog.error");
    const takeLabel = copy("catalog.take_button");
    const searchTexts = {
      label: copy("catalog.search_label"),
      placeholder: copy("catalog.search_placeholder"),
      buttonLabel: copy("catalog.search_button"),
    };

    const committeeNote = copy("measure.committee_note");
    // The committee in working order: member name and the work the member does.
    const roster = COMMITTEE_STAGES.map((stage) => ({
      stage,
      name: copy(`committee.members.${stage}.name`),
      role: copy(`stage_names.${stage}`),
    }));
    const restoredNotice = copy("measure.restored_notice");
    const signUpHrefs = {
      scientist: signUpHref("/", "scientist"),
      business: signUpHref("/", "business"),
    };
    const session = await createClient();
    const { data: claimsData } = await session.auth.getClaims();
    const signedIn = Boolean(claimsData?.claims);
    const dashboardLinkLabel = signedIn ? copy("nav.dashboard_link") : "";

    const catalog = await loadCatalog(term);
    const externalRows = catalog.ok
      ? catalog.rows.filter((r) => r.source_type === "external")
      : [];
    // Resolve each license text once per distinct status (an empty catalog reads no license key).
    const licenseTexts = new Map<string, string>();
    for (const row of externalRows) {
      if (row.license_status !== null && !licenseTexts.has(row.license_status)) {
        licenseTexts.set(row.license_status, copy(`catalog.license_status.${row.license_status}`));
      }
    }
    const citationLabels =
      externalRows.length > 0
        ? {
          citationLabel: copy("catalog.citation_label"),
          doiLabel: copy("catalog.doi_label"),
          licenseLabel: copy("catalog.license_label"),
          citationExpandLabel: copy("catalog.citation_expand"),
        }
        : null;
    const noRows = catalog.ok && catalog.rows.length === 0;
    const emptyText = term !== "" && noRows ? copy("catalog.search_empty") : copy("catalog.empty");
    const cards: CatalogCardProps[] = catalog.ok
      ? catalog.rows.map((row) => {
        const base = {
          name: row.name,
          responseCount: row.response_count,
          normsTarget,
          countTemplate,
          linkToken: row.catalog_link_token,
          takeLabel,
        };
        if (row.source_type === "external") {
          return {
            ...base,
            sourceType: "external",
            externalLabel,
            citation: row.citation,
            doi: row.doi,
            licenseText:
              row.license_status === null ? null : (licenseTexts.get(row.license_status) ?? null),
            ...citationLabels,
          };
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
            <NavLink href="/dashboard">{dashboardLinkLabel}</NavLink>
          ) : undefined
        }
      >
        <div className="flex min-w-0 flex-col gap-16 min-[760px]:gap-18">
          <MeasureBox
            heading={copy("measure.heading")}
            eyebrow={copy("measure.eyebrow")}
            tagline={copy("measure.tagline")}
            committeeNote={committeeNote}
            roleDescriptions={{
              scientist: copy("measure.role_desc_scientist"),
              business: copy("measure.role_desc_business"),
            }}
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
          <CommitteeRoster label={committeeNote} members={roster} />
          <CatalogSection
            heading={copy("catalog.heading")}
            aside={<CatalogSearch {...searchTexts} defaultValue={term} maxLength={maxChars} />}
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
