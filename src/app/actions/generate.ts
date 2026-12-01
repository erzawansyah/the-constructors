"use server";

import { signUpHref } from "@/lib/auth/auth-links";
import { createClient as createSessionClient } from "@/lib/supabase/server";
import { startRun, type StartRunResult } from "./pipeline-run";

/**
 * Landing_Page generate action (run-screen Requirements 1.1, 1.8, 2.5, 2.6, 2.10).
 * Checks the session first. Without a user it returns the sign-up target and reads
 * nothing else. The Request_Text never goes into an error, URL, redirect or log line.
 */

export type GenerateResult =
  | StartRunResult
  | { status: "signed_out"; signUpHref: string };

export async function generateRun(
  requestText: unknown,
  creatorRole: unknown,
): Promise<GenerateResult> {
  const supabase = await createSessionClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    // signUpHref drops a role that is not "scientist" or "business".
    return { status: "signed_out", signUpHref: signUpHref("/", creatorRole) };
  }
  return startRun(
    typeof requestText === "string" ? requestText : "",
    String(creatorRole),
  );
}
