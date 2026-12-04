/**
 * Pill classes for links and buttons that are not the shadcn Button
 * ("Committee in Color"): the primary navy pill and the outline pill. Links use
 * them directly; a Button gets them through `className`.
 */

/** Primary pill: navy fill, accent on hover and focus. */
export const PILL_PRIMARY_CLASS =
  "inline-flex min-h-12 max-w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-[15.5px] font-[650] " +
  "text-primary-foreground no-underline outline-none transition-colors hover:bg-accent-mark hover:text-on-accent " +
  "focus-visible:bg-accent-mark focus-visible:text-on-accent focus-visible:ring-3 focus-visible:ring-ring/50 " +
  "disabled:pointer-events-none disabled:opacity-50";

/** Outline pill: a 2 px foreground ring, muted fill on hover. */
export const PILL_OUTLINE_CLASS =
  "inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full bg-transparent px-5 text-[14.5px] font-semibold " +
  "border-transparent text-foreground no-underline shadow-[inset_0_0_0_2px_var(--foreground)] outline-none transition-colors " +
  "hover:border-transparent hover:bg-muted dark:bg-transparent dark:hover:bg-muted " +
  "focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";

/** Small muted pill for row actions (Edit, Delete). */
export const PILL_SMALL_MUTED_CLASS =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-muted px-3.5 text-[13.5px] font-semibold " +
  "text-foreground outline-none transition-colors hover:bg-[color-mix(in_oklch,var(--accent-mark)_14%,var(--muted))] " +
  "focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";

/** Danger pill: the dropped status colour, used only to confirm a delete. */
export const PILL_DANGER_CLASS =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-dropped px-3.5 text-[13.5px] font-semibold " +
  "text-on-dropped outline-none transition-opacity hover:bg-dropped hover:text-on-dropped hover:opacity-90 " +
  "focus-visible:bg-dropped focus-visible:text-on-dropped focus-visible:ring-3 focus-visible:ring-ring/50";
