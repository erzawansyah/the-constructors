"use client";

import { useActionState, useState } from "react";
import { FieldError } from "@/components/atoms/FieldError";
import { PILL_PRIMARY_CLASS } from "@/components/atoms/pill-classes";
import { SubmitButton } from "@/components/atoms/SubmitButton";
import { RoleToggle, type CreatorRole } from "@/components/molecules/RoleToggle";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** State returned by the auth server action; `error` is the text to show. */
export type AuthFormState = { error: string | null };

export type AuthFormProps = {
  mode: "sign-in" | "sign-up";
  labels: {
    email: string;
    password: string;
    submit: string;
    /** Required in sign-up mode (Requirement 6.2). */
    roleLabels?: { scientist: string; business: string };
  };
  /**
   * Server action bound by the page. Reads `email`, `password` and, in
   * sign-up mode, `role` from the form data and returns the error text on
   * failure (Requirements 6.5, 6.10).
   */
  action: (state: AuthFormState, formData: FormData) => Promise<AuthFormState>;
  /** Role chosen in the Measure_Box (Requirement 4.7). */
  presetRole?: CreatorRole;
};

/** Sign-in and sign-up form (Requirements 6.2-6.5, 6.10). */
export function AuthForm({ mode, labels, action, presetRole }: AuthFormProps) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  const [role, setRole] = useState<CreatorRole | null>(
    presetRole === undefined ? null : presetRole,
  );
  if (mode === "sign-up" && labels.roleLabels === undefined) {
    throw new Error("AuthForm: labels.roleLabels is required in sign-up mode.");
  }
  return (
    <form
      data-slot="auth-form"
      action={formAction}
      className="flex w-full flex-col gap-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-email">{labels.email}</Label>
        <Input id="auth-email" name="email" type="email" autoComplete="email" required className="h-12 rounded-full px-[18px] text-base" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-password">{labels.password}</Label>
        <Input
          id="auth-password"
          name="password"
          type="password"
          autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
          required
          className="h-12 rounded-full px-[18px] text-base"
        />
      </div>
      {mode === "sign-up" && labels.roleLabels !== undefined ? (
        <RoleToggle value={role} onChange={setRole} labels={labels.roleLabels} name="role" />
      ) : null}
      <FieldError message={state.error === null ? undefined : state.error} />
      <div>
        <SubmitButton label={labels.submit} pending={pending} className={PILL_PRIMARY_CLASS} />
      </div>
    </form>
  );
}
