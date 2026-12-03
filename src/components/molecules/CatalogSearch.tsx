export type CatalogSearchProps = {
  label: string;
  placeholder: string;
  buttonLabel: string;
  defaultValue: string;
  maxLength: number;
};

/** Catalog search: a plain GET form to `/` (catalog-respondent FR-CAT-15). Server-safe, no hooks. */
export function CatalogSearch({
  label,
  placeholder,
  buttonLabel,
  defaultValue,
  maxLength,
}: CatalogSearchProps) {
  return (
    <form
      method="get"
      action="/"
      role="search"
      data-slot="catalog-search"
      className="flex flex-wrap items-center gap-2"
    >
      <label htmlFor="catalog-q" className="text-sm font-medium">
        {label}
      </label>
      <input
        id="catalog-q"
        name="q"
        type="search"
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        className="h-9 min-w-48 flex-1 rounded-md border border-input bg-transparent px-3 text-sm"
      />
      <button
        type="submit"
        className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
      >
        {buttonLabel}
      </button>
    </form>
  );
}
