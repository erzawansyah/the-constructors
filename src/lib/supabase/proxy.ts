// Session refresh and route guard, called from `src/proxy.ts` on every matched request.
//
// A request-scoped Session_Client (publishable key only) reads the request cookies,
// `auth.getClaims()` refreshes an expiring token, and `setAll` writes the new cookies
// and the no-cache headers onto the response. Signed-out requests for a Creator page
// are redirected to `/sign-in?next=<path>` so sign-in can return the visitor there.
// The proxy grants no access by itself: RLS is the real gate.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { checkPublicEnv } from "./env";

/** Path of the sign-in page that signed-out Creators are sent to. */
export const SIGN_IN_PATH = "/sign-in";

/** Query parameter on the sign-in URL that carries the path to return to. */
export const RETURN_PATH_PARAM = "next";

const PROTECTED_PREFIXES = ["/dashboard", "/generate"] as const;

// Headers @supabase/ssr passes to `setAll` when auth cookies are set.
const NO_CACHE_HEADERS = new Set(["cache-control", "expires", "pragma"]);

/** True for `/dashboard`, `/dashboard/**`, `/generate` and `/generate/**`. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** The sign-in URL for a signed-out request, carrying its path and query as `next`. */
export function signInRedirectUrl(requestUrl: URL): URL {
  const target = new URL(SIGN_IN_PATH, requestUrl);
  target.searchParams.set(
    RETURN_PATH_PARAM,
    `${requestUrl.pathname}${requestUrl.search}`,
  );
  return target;
}

export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  const { url, publishableKey } = checkPublicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet, headers) => {
        // Set on the request so the page rendered after the proxy sees the new
        // session, then rebuild the response from it and set on the response.
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value),
        );
      },
    },
  });

  // Nothing may run between createServerClient and getClaims: getClaims triggers the refresh.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);

  if (!signedIn && isProtectedPath(request.nextUrl.pathname)) {
    const redirect = NextResponse.redirect(signInRedirectUrl(request.nextUrl));
    // Keep any cookie writes (for example a cleared session) and the no-cache headers.
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    response.headers.forEach((value, key) => {
      if (NO_CACHE_HEADERS.has(key.toLowerCase()))
        redirect.headers.set(key, value);
    });
    return redirect;
  }

  return response;
}
