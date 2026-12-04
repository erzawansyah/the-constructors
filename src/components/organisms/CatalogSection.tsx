import type { ReactNode } from "react";
import { CatalogCard, type CatalogCardProps } from "@/components/molecules/CatalogCard";

export type CatalogSectionProps = {
  cards: CatalogCardProps[];
  /** `catalog.empty`. */
  emptyText: string;
  /** True when `catalog_list` failed; `errorText` is then required. */
  error?: boolean;
  /** `catalog.error`. */
  errorText?: string;
  /** `catalog.heading`; shown above the list when given. */
  heading?: string;
  /** Shown on the heading row, right of the heading (the catalog search on the home page). */
  aside?: ReactNode;
};

/** The dashed box of the empty and error states (app-shell-design R-CATALOG). */
const STATE_BOX = "rounded-3xl border-2 border-dashed p-7 text-center";

/** Catalog list (Requirements 5.1, 5.8, 5.9): cards, the empty text or the error text. */
export function CatalogSection({ heading, aside, ...rest }: CatalogSectionProps) {
  if (heading === undefined && aside === undefined) {
    return <CatalogBody {...rest} />;
  }
  return (
    <section
      data-slot="catalog-heading-wrap"
      aria-label={heading}
      className="flex min-w-0 flex-col gap-5"
    >
      <div
        data-slot="catalog-heading-row"
        className="flex min-w-0 flex-wrap items-end justify-between gap-4"
      >
        {heading !== undefined ? (
          <h2 className="min-w-0 font-display text-[clamp(1.8rem,3.4vw,2.25rem)] font-[750] leading-[1.1] tracking-[-0.015em]">
            {heading}
          </h2>
        ) : null}
        {aside}
      </div>
      <CatalogBody {...rest} />
    </section>
  );
}

function CatalogBody({ cards, emptyText, error, errorText }: Omit<CatalogSectionProps, "heading" | "aside">) {
  if (error === true) {
    if (errorText === undefined) {
      throw new Error("CatalogSection received error=true without errorText.");
    }
    return (
      <p data-slot="catalog-error" role="alert" className={`${STATE_BOX} text-dropped`}>
        {errorText}
      </p>
    );
  }
  if (cards.length === 0) {
    return (
      <p data-slot="catalog-empty" className={`${STATE_BOX} text-muted-foreground`}>
        {emptyText}
      </p>
    );
  }
  return (
    <ul
      data-slot="catalog-section"
      className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-[18px]"
    >
      {cards.map((card, index) => (
        <li key={`${index}:${card.name}`} className="flex min-w-0">
          <CatalogCard {...card} />
        </li>
      ))}
    </ul>
  );
}
