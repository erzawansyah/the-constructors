import "server-only";
/**
 * Reads the account the page header shows (`auth.sign_in_button`, `auth.sign_out_button` and the
 * session email) for the root layout, which hands it to the header through `SiteChromeProvider`.
 * Returns null, and logs, when the session cannot be read: the header then shows no account
 * element, which claims nothing about the visitor.
 */
import type { SiteAccount } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { copy } from "./copy";

export async function siteAccount(
  signOutAction: () => void | Promise<void>,
): Promise<SiteAccount | null> {
  const signInLabel = copy("auth.sign_in_button");
  const signOutLabel = copy("auth.sign_out_button");
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    if (error !== null) throw error;
    const claims = data?.claims;
    if (!claims) return { kind: "signed_out", signInLabel };
    const email = typeof claims.email === "string" ? claims.email : "";
    return { kind: "signed_in", email, signOutLabel, signOutAction };
  } catch (error) {
    console.error("The header account could not be read from the session.", error);
    return null;
  }
}
