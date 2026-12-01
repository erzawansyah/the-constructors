import "server-only";
// Session_Client: @supabase/ssr, publishable key only, cookie-based.
// Runs as `anon` with no session and as `authenticated` with a Creator session.
// Never reads SUPABASE_SECRET_KEY and never imports admin.ts.
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { checkPublicEnv } from "./env";

export async function createClient() {
  const cookieStore = await cookies();
  const { url, publishableKey } = checkPublicEnv();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, which cannot set cookies;
          // the proxy refreshes the session and writes the cookies instead.
        }
      },
    },
  });
}
