import "server-only";
// Service_Role client — never import in browser code.
// Runs as `service_role` (bypasses RLS). For server routes and the pipeline worker only.

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { checkPublicEnv, checkSecretEnv } from "./env";

export function createClient() {
  const { url } = checkPublicEnv();
  const secretKey = checkSecretEnv();
  return createSupabaseClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
