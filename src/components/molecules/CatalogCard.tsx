import Link from "next/link";
import { DOI_SHAPE } from "@/agents/literature/doi";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LadderGauge } from "./LadderGauge";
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
    }
  );

const COUNT_TEMPLATE_KEY = "catalog.response_count_template";

type ExternalProps = Extract<CatalogCardProps, { sourceType: "external" }>;

/** Citation, DOI and license of an external scale; one pair per non-null part (FR-CAT-21 to 26). */
function CitationLine({
  citation,
  doi,
  licenseText,
  citationLabel,
  doiLabel,
  licenseLabel,
}: ExternalProps) {
  const hasCitation = citation !== undefined && citation !== null;
  const hasDoi = doi !== undefined && doi !== null;
  const hasLicense = licenseText !== undefined && licenseText !== null;
  if (!hasCitation && !hasDoi && !hasLicense) return null;
  return (
    <dl data-slot="citation-line" className="text-sm text-muted-foreground">
      {hasCitation ? (
        <div className="flex gap-1">
          <dt>{citationLabel}</dt>
          <dd>{citation}</dd>
        </div>
      ) : null}
      {hasDoi ? (
        <div className="flex gap-1">
          <dt>{doiLabel}</dt>
          <dd>
            {DOI_SHAPE.test(doi) ? (
              <a
                href={`https://doi.org/${encodeURI(doi)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 hover:underline"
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
        <div className="flex gap-1">
          <dt>{licenseLabel}</dt>
          <dd>{licenseText}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * One catalog entry (Requirements 5.2–5.7, 3.11): the name, the Badge-size
 * ladder for app-built scales or the external label for external scales, and
 * the response count against the Norms_Target with both numbers in MonoNumber.
 */
export function CatalogCard(props: CatalogCardProps) {
  const { name, responseCount, normsTarget, countTemplate, linkToken } = props;
  const href =
    linkToken === undefined || linkToken === null || linkToken === ""
      ? null
      : `/s/${encodeURIComponent(linkToken)}`;

  return (
    <Card
      data-slot="catalog-card"
      data-source-type={props.sourceType}
      className="w-full min-w-0 gap-2.5 rounded-3xl border ring-0 [--card-spacing:--spacing(6)] motion-safe:transition-[translate,box-shadow] motion-safe:duration-250 motion-safe:hover:-translate-y-[3px]"
    >
      <CardHeader>
        <CardTitle className="font-display text-[22px] leading-tight font-[750] break-words [font-variation-settings:'SOFT'_100,'WONK'_0]">
          {href === null ? (
            name
          ) : (
            <Link
              href={href}
              className="rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {name}
            </Link>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-2.5">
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
          <>
            <span
              data-slot="external-label"
              className="inline-flex rounded-full bg-muted px-3 py-1 text-[13px] font-[650] text-foreground"
            >
              {props.externalLabel}
            </span>
            <CitationLine {...props} />
          </>
        )}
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
      </CardContent>
    </Card>
  );
}
