// Browser client factory. Uses the publishable key only, so requests run as
// `anon`, or as `authenticated` once a Creator is signed in.
// Never reads SUPABASE_SECRET_KEY and never imports admin.ts.

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { checkPublicEnv } from "./env";

export function createClient() {
  const { url, publishableKey } = checkPublicEnv();
  return createSupabaseClient(url, publishableKey);
}
