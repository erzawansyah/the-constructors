import Link from "next/link";
import { MonoNumber } from "@/components/atoms/MonoNumber";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
      }
  );

const COUNT_TEMPLATE_KEY = "catalog.response_count_template";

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
    <Card data-slot="catalog-card" data-source-type={props.sourceType} size="sm">
      <CardHeader>
        <CardTitle>
          {href === null ? (
            name
          ) : (
            <Link href={href} className="underline-offset-4 hover:underline">
              {name}
            </Link>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-2">
        {props.sourceType === "app_built" ? (
          <ValidityBadge
            tier={props.tier}
            label={props.tierLabel}
            template={props.badgeTemplate}
          />
        ) : (
          <span data-slot="external-label" className="text-sm text-muted-foreground">
            {props.externalLabel}
          </span>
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
