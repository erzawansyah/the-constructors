// Pure validation of the `next` return path used after sign-in and sign-up.
// Owner decision: accept only a same-site relative path, otherwise `/dashboard`.

/** Where a visitor goes after sign-in or sign-up when `next` is missing or unsafe. */
export const DEFAULT_RETURN_PATH = "/dashboard";

// C0 controls (including tab, CR, LF) and DEL. Browsers strip or reinterpret some of
// these inside URLs, which can turn "/\t/host" into "//host".
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/** True if `value` is a same-site relative path: starts with one `/`, no `//` start, no backslash, no control character. */
export function isSafeReturnPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\")) return false;
  return !CONTROL_CHARACTERS.test(value);
}

/** The path to redirect to after authentication: `next` if it is safe, else `/dashboard`. */
export function resolveReturnPath(next: unknown): string {
  return isSafeReturnPath(next) ? next : DEFAULT_RETURN_PATH;
}
