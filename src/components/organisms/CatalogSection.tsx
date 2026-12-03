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
};

/** Catalog list (Requirements 5.1, 5.8, 5.9): cards, the empty text or the error text. */
export function CatalogSection({ heading, ...rest }: CatalogSectionProps) {
  if (heading === undefined) {
    return <CatalogBody {...rest} />;
  }
  return (
    <section data-slot="catalog-heading-wrap" aria-label={heading} className="flex min-w-0 flex-col gap-3">
      <h2 className="font-display text-lg font-semibold">{heading}</h2>
      <CatalogBody {...rest} />
    </section>
  );
}

function CatalogBody({ cards, emptyText, error, errorText }: Omit<CatalogSectionProps, "heading">) {
  if (error === true) {
    if (errorText === undefined) {
      throw new Error("CatalogSection received error=true without errorText.");
    }
    return (
      <p data-slot="catalog-error" role="alert" className="text-sm text-dropped">
        {errorText}
      </p>
    );
  }
  if (cards.length === 0) {
    return (
      <p data-slot="catalog-empty" className="text-sm text-muted-foreground">
        {emptyText}
      </p>
    );
  }
  return (
    <ul data-slot="catalog-section" className="grid gap-4 sm:grid-cols-2">
      {cards.map((card, index) => (
        <li key={`${index}:${card.name}`} className="min-w-0">
          <CatalogCard {...card} />
        </li>
      ))}
    </ul>
  );
}
