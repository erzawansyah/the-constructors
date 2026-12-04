/**
 * Review action result types (report-and-review task 2.5). Type-only and
 * client-safe: no import, no runtime value.
 */

export type ReviewErrorCode =
  | "save_error"
  | "save_conflict"
  | "edit_empty"
  | "edit_too_long"
  | "edit_unknown_item"
  | "rename_empty"
  | "rename_too_long"
  | "publish_empty"
  | "publish_dimension_empty"
  | "publish_run_not_succeeded"
  | "publish_not_confirmed"
  | "reserve_unknown"
  | "reserve_duplicate"
  | "reserve_dimension_missing";

export type ReviewActionState =
  | { status: "idle" }
  | { status: "ok" }
  | { status: "error"; code: ReviewErrorCode };
