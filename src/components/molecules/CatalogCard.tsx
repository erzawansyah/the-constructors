import Link from "next/link";
import { useId } from "react";
import { DOI_SHAPE } from "@/agents/literature/doi";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LadderGauge } from "./LadderGauge";
import { ProgressBar } from "./ProgressBar";
import { TemplateText } from "./TemplateText";
import { ValidityBadge } from "./ValidityBadge";

type CatalogCardBase = {
  /** Scale `name` from `catalog_list` (Requirement 5.2). */
  name: string;
  /** `catalog_list.response_count`: real human responses only (Requirement 5.6). */
  responseCount: number;
  /** The Norms_Target (`feedback_tiers.tier3_min`, read by the page). */
  normsTarget: number;
  /** Raw `catalog.response_count_template`, placeholders `{count}` and `{target}` unfilled. */
  countTemplate: string;
  /** `catalog_link_token`; when given, the card links to `/s/{token}` (Requirement 5.7). */
  linkToken?: string | null;
  /** Resolved `catalog.take_button`; the text of the call to take the scale. */
  takeLabel: string;
};

export type CatalogCardProps = CatalogCardBase &
  (
    | {
      sourceType: "app_built";
      /** The scale's `validity_tier`; ValidityBadge validates it (Requirement 3.10). */
      tier: number;
      /** Resolved label of rung `tier`. */
      tierLabel: string;
      /** Raw `badge.rung_template`. */
      badgeTemplate: string;
    }
    | {
      sourceType: "external";
      /** Resolved `catalog.external_label` (Requirements 3.11, 5.4). */
      externalLabel: string;
      /** `catalog_list.citation`; null omits the part. */
      citation?: string | null;
      /** `catalog_list.doi`; null omits the part. */
      doi?: string | null;
      /** Resolved `catalog.license_status.<status>`; null omits the part. */
      licenseText?: string | null;
      /** Resolved `catalog.citation_label`. */
      citationLabel?: string;
      /** Resolved `catalog.doi_label`. */
      doiLabel?: string;
      /** Resolved `catalog.license_label`. */
      licenseLabel?: string;
      /** Resolved `catalog.citation_expand`; the label of the "show full citation" disclosure. */
      citationExpandLabel?: string;
    }
  );

const COUNT_TEMPLATE_KEY = "catalog.response_count_template";

type ExternalProps = Extract<CatalogCardProps, { sourceType: "external" }>;

const MUTED_LABEL = "text-xs font-medium text-muted-foreground";

/**
 * Citation, DOI and license of an external scale; one group per non-null part (FR-CAT-21 to 26).
 * The citation label sits on its own small muted line, the citation is clamped to three lines and
 * a native `<details>` disclosure lifts the clamp. The DOI is a mono link and the license a chip.
 */
function CitationLine({
  citation,
  doi,
  licenseText,
  citationLabel,
  doiLabel,
  licenseLabel,
  citationExpandLabel,
}: ExternalProps) {
  const hasCitation = citation !== undefined && citation !== null;
  const hasDoi = doi !== undefined && doi !== null;
  const hasLicense = licenseText !== undefined && licenseText !== null;
  if (!hasCitation && !hasDoi && !hasLicense) return null;
  return (
    <dl
      data-slot="citation-line"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground"
    >
      {hasCitation ? (
        <div className="group/citation flex min-w-0 basis-full flex-col gap-0.5">
          <dt className={MUTED_LABEL}>{citationLabel}</dt>
          <dd className="min-w-0">
            <p
              data-slot="citation-text"
              className="line-clamp-3 break-words group-has-[details[open]]/citation:line-clamp-none"
            >
              {citation}
            </p>
            {citationExpandLabel !== undefined ? (
              <details className="mt-1">
                <summary className="inline-block cursor-pointer rounded-sm text-xs font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  {citationExpandLabel}
                </summary>
              </details>
            ) : null}
          </dd>
        </div>
      ) : null}
      {hasDoi ? (
        <div className="flex min-w-0 items-center gap-1.5">
          <dt className={MUTED_LABEL}>{doiLabel}</dt>
          <dd className="min-w-0 font-mono text-xs break-all">
            {DOI_SHAPE.test(doi) ? (
              <a
                href={`https://doi.org/${encodeURI(doi)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {doi}
              </a>
            ) : (
              doi
            )}
          </dd>
        </div>
      ) : null}
      {hasLicense ? (
        <div className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs">
          <dt className="text-muted-foreground">{licenseLabel}</dt>
          <dd className="font-[650] text-foreground">{licenseText}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * One catalog entry (Requirements 5.2–5.7, 3.11): the source chip (the ladder badge for app-built
 * scales, the external label for external scales) above the name, the citation block of an
 * external scale, then a bottom group pinned to the card end: the call to take the scale and the
 * response count against the Norms_Target with both numbers in MonoNumber. An app-built card
 * shows that count as a progress bar.
 */
export function CatalogCard(props: CatalogCardProps) {
  const { name, responseCount, normsTarget, countTemplate, linkToken, takeLabel } = props;
  const href =
    linkToken === undefined || linkToken === null || linkToken === ""
      ? null
      : `/s/${encodeURIComponent(linkToken)}`;
  const titleId = useId();

  return (
    <Card
      data-slot="catalog-card"
      data-source-type={props.sourceType}
      className="h-full w-full min-w-0 gap-3 rounded-3xl border ring-0 [--card-spacing:--spacing(6)] motion-safe:transition-[translate,box-shadow] motion-safe:duration-250 motion-safe:hover:-translate-y-[3px]"
    >
      <CardHeader className="gap-3">
        {props.sourceType === "app_built" ? (
          <div className="flex flex-wrap items-center gap-2">
            <ValidityBadge
              tier={props.tier}
              label={props.tierLabel}
              template={props.badgeTemplate}
            />
            <LadderGauge tier={props.tier} />
          </div>
        ) : (
          <span
            data-slot="external-label"
            className="inline-flex w-fit rounded-full bg-muted px-3 py-1 text-[13px] font-[650] text-foreground"
          >
            {props.externalLabel}
          </span>
        )}
        <CardTitle
          id={titleId}
          className="font-display text-[22px] leading-tight font-[750] break-words [font-variation-settings:'SOFT'_100,'WONK'_0]"
        >
          {name}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-1 flex-col gap-3">
        {props.sourceType === "external" ? <CitationLine {...props} /> : null}
        <div
          data-slot="catalog-card-footer"
          className="mt-auto flex flex-col items-start gap-3 pt-1"
        >
          {href === null ? null : (
            <Link
              href={href}
              aria-describedby={titleId}
              className="inline-flex min-h-11 items-center rounded-full border border-foreground/25 bg-transparent px-5 text-sm font-[650] text-foreground no-underline outline-none transition-colors hover:border-accent-mark hover:bg-accent-mark/10 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {takeLabel}
            </Link>
          )}
          {props.sourceType === "app_built" && Number.isFinite(normsTarget) && normsTarget > 0 ? (
            <div className="w-full">
              <ProgressBar
                current={responseCount}
                total={normsTarget}
                template={countTemplate}
                templateName={COUNT_TEMPLATE_KEY}
                placeholders={{ current: "count", total: "target" }}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              <TemplateText
                templateName={COUNT_TEMPLATE_KEY}
                template={countTemplate}
                values={{
                  count: <MonoNumber value={responseCount} />,
                  target: <MonoNumber value={normsTarget} />,
                }}
              />
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
