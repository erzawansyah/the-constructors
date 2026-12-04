export type CatalogSearchProps = {
  label: string;
  placeholder: string;
  buttonLabel: string;
  defaultValue: string;
  maxLength: number;
};

/**
 * Catalog search: a plain GET form to `/` (catalog-respondent FR-CAT-15). Server-safe, no hooks.
 * The label is visually hidden but stays the field's accessible name (app-shell-design R-CATALOG).
 */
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
      className="flex min-w-0 max-w-[26rem] flex-[1_1_20rem] flex-nowrap items-center gap-2"
    >
      <label htmlFor="catalog-q" className="sr-only">
        {label}
      </label>
      <input
        id="catalog-q"
        name="q"
        type="search"
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        className="min-h-[46px] min-w-0 flex-1 rounded-full border-0 bg-card px-[18px] py-2 text-[15px] text-foreground shadow-[inset_0_0_0_1.5px_var(--input)] outline-none placeholder:text-muted-foreground focus-visible:shadow-[inset_0_0_0_2.5px_var(--accent-mark)]"
      />
      <button
        type="submit"
        className="min-h-[46px] shrink-0 cursor-pointer rounded-full bg-transparent px-5 text-[15.5px] font-[650] text-foreground shadow-[inset_0_0_0_2px_var(--foreground)] outline-none transition-[background-color,color,translate] duration-150 hover:bg-foreground hover:text-background focus-visible:ring-3 focus-visible:ring-ring/50 motion-safe:hover:-translate-y-0.5"
      >
        {buttonLabel}
      </button>
    </form>
  );
}
