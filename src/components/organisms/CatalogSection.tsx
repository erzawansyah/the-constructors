import { CatalogCard, type CatalogCardProps } from "@/components/molecules/CatalogCard";

export type CatalogSectionProps = {
  cards: CatalogCardProps[];
  /** `catalog.empty`. */
  emptyText: string;
  /** True when `catalog_list` failed; `errorText` is then required. */
  error?: boolean;
  /** `catalog.error`. */
  errorText?: string;
};

/** Catalog list (Requirements 5.1, 5.8, 5.9): cards, the empty text or the error text. */
export function CatalogSection({ cards, emptyText, error, errorText }: CatalogSectionProps) {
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
