// Pure builders for the cross links between the sign-in and sign-up pages.
// Decision: `next` is carried only when `isSafeReturnPath(next)` is true (so an absent
// or unsafe value is dropped, and `/dashboard` is never added by the link itself).
// `role` is carried only on the way to sign-up, and only if it is `scientist` or `business`.

import { isSafeReturnPath } from "./return-path";

const SIGN_IN_PATH = "/sign-in";
const SIGN_UP_PATH = "/sign-up";

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Link target to the sign-up page, carrying a safe `next` and a valid `role`. */
export function signUpHref(next: unknown, role: unknown): string {
  const params = new URLSearchParams();
  if (role === "scientist" || role === "business") params.set("role", role);
  if (isSafeReturnPath(next)) params.set("next", next);
  return withQuery(SIGN_UP_PATH, params);
}

/** Link target to the sign-in page, carrying a safe `next`. */
export function signInHref(next: unknown): string {
  const params = new URLSearchParams();
  if (isSafeReturnPath(next)) params.set("next", next);
  return withQuery(SIGN_IN_PATH, params);
}
