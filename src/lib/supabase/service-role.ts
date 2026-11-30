// Service_Role client factory — never import in browser code.
// Runs as `service_role` (bypasses RLS). For server routes and the pipeline worker only.
// No `server-only` import here so the pipeline worker (plain Node) can use it;
// Next.js code goes through `admin.ts`, which keeps the guard.

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { checkPublicEnv, checkSecretEnv } from "./env";

export function createServiceRoleClient() {
  const { url } = checkPublicEnv();
  const secretKey = checkSecretEnv();
  return createSupabaseClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
