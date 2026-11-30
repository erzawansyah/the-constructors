/**
 * Compile-time checks for the typed `get()` accessor (design "get.ts", D8).
 *
 * Checked by `npm run typecheck` only. The function below is never called, so
 * no config file is read. This file does not match vitest's `*.test.ts`
 * pattern and is not run as a test.
 */
import { get, type KeyPath } from "../get";
import type { ConfigData } from "../files";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;

// Leaf paths are produced; sections and array elements are not (D8).
export type _LeafPath = Expect<
  "content_panel.i_cvi_threshold" extends KeyPath<ConfigData<"procedure">>
    ? true
    : false
>;
export type _NoSectionPath = Expect<
  "content_panel" extends KeyPath<ConfigData<"procedure">> ? false : true
>;
export type _NoArrayIndex = Expect<
  "language_review.defect_flags.0" extends KeyPath<ConfigData<"procedure">>
    ? false
    : true
>;

export function _typeChecks(): void {
  const iCvi = get("procedure", "content_panel.i_cvi_threshold");
  type _ICvi = Expect<Equal<typeof iCvi, number>>;

  const flags = get("procedure", "language_review.defect_flags");
  type _Flags = Expect<Equal<typeof flags, string[]>>;

  const vendor = get("model", "embedding.provider");
  type _Vendor = Expect<Equal<typeof vendor, string>>;

  // @ts-expect-error unknown key path
  get("procedure", "content_panel.no_such_key");
  // @ts-expect-error a section is not a leaf
  get("procedure", "content_panel");
  // @ts-expect-error path belongs to another file
  get("copy", "content_panel.i_cvi_threshold");
  // @ts-expect-error no default-value parameter (Requirement 10.5)
  get("procedure", "content_panel.i_cvi_threshold", undefined, 0.78);
}
