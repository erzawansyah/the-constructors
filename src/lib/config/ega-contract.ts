/**
 * The eight `config` fields of the R service `/ega` request, in the order of
 * `r-service/CONTRACT.md` (design "ega.ts", Requirement 11.5).
 *
 * This module holds only the constant and its type, so that the procedure
 * schema can type `structural_screening` without importing `ega.ts` (which
 * imports the loader, which imports the schema). `ega.ts` re-exports it.
 */
export const EGA_CONTRACT_FIELDS = Object.freeze([
  "wto_threshold",
  "stability_threshold",
  "boot_iterations",
  "network_method",
  "community_algorithm",
  "random_seed",
  "uva_method",
  "bootstrap_type",
] as const);

export type EgaContractField = (typeof EGA_CONTRACT_FIELDS)[number];
