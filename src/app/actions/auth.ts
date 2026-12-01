"use server";

import { redirect } from "next/navigation";
import type { AuthFormState } from "@/components/organisms/AuthForm";
import { resolveReturnPath } from "@/lib/auth/return-path";
import { copy } from "@/lib/copy/copy";
import { createClient } from "@/lib/supabase/server";

function textField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Sign-up (Requirements 6.2, 6.10). The pages bind the validated `next` value as the
 * first argument; it is validated again here before redirecting. A failure returns
 * `auth.sign_up_error` and stays on the page.
 */
export async function signUp(
  next: string | null | undefined,
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = textField(formData, "email");
  const password = textField(formData, "password");
  const role = textField(formData, "role");
  const failure = { error: copy("auth.sign_up_error") };
  if (email === "" || password === "" || (role !== "scientist" && role !== "business")) {
    return failure;
  }

  let succeeded = false;
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { role } },
    });
    succeeded = error === null;
  } catch {
    succeeded = false;
  }
  if (!succeeded) return failure;
  // redirect() throws, so it stays outside the try block.
  redirect(resolveReturnPath(next));
}

/** Sign-in (Requirement 6.5). A failure returns `auth.error_generic` and stays on the page. */
export async function signIn(
  next: string | null | undefined,
  _state: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = textField(formData, "email");
  const password = textField(formData, "password");
  const failure = { error: copy("auth.error_generic") };
  if (email === "" || password === "") return failure;

  let succeeded = false;
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    succeeded = error === null;
  } catch {
    succeeded = false;
  }
  if (!succeeded) return failure;
  redirect(resolveReturnPath(next));
}

/** Sign-out (Requirement 6.4): ends the session and goes to the landing page. */
export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
